import { useEffect, useMemo } from "react"
import type { DiskText, TextWrite } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import { everyVisible } from "../lib/every-visible.ts"
import { requestErrorText } from "../lib/request-error.ts"
import { currentComputer } from "../machines/computers.ts"
import { createStore, useStore } from "../store.ts"
import { dismissToastsAbout, toast } from "../ui.ts"
import { tellMissed } from "./drafts/missed-words.tsx"
import { DRAFTS } from "./drafts/window-drafts.ts"
import { type Sent, isSent } from "./sent-text.ts"
import type { Drafts, Held, LoadNote } from "./text-drafts.ts"

export interface TextSource {
  readonly key: string
  readonly name: string
  read(known?: string): Promise<DiskText | "unchanged" | null>
  write(text: string, base: string | null): Promise<TextWrite>
  pick?(encoding: NonNullable<DiskText["encoding"]>): void
}

export class TextRefused extends Error {}

export interface TextState {
  readonly phase: "loading" | "ready" | "gone" | "failed"
  readonly text: string
  readonly disk: DiskText | null
  readonly conflict?: { readonly disk: DiskText | null; readonly kept?: string }
  readonly held: Held
  readonly saving: boolean
  readonly error?: string
  readonly refused?: boolean
  readonly outside: number
}

export interface TextSnapshot {
  readonly text: string
  readonly disk: DiskText | null
}

const SAVE_AFTER_MS = 800
const SAVE_LONG_AFTER_MS = 3000
const LONG_CHARS = 4 * 1024 * 1024
const RETRY_MS = 5000
const POLL_MS = 2000
const LEAVING_MS = 2000
const SETTLE_TRIES = 5
const MARK = "\uFEFF"
const FAR_APART_FROM_CHARS = 1024 * 1024
const CHARS_PER_MS = 1000
const REST_PER_READ = 10
const MAX_REST_MS = 60_000

export const restAfter = (chars: number, tookMs: number): number =>
  chars < FAR_APART_FROM_CHARS ? 0 : Math.min(MAX_REST_MS, Math.max(chars / CHARS_PER_MS, tookMs * REST_PER_READ))

const slotOf = (key: string): string => {
  const computer = currentComputer()
  return computer ? `${computer.server} ${computer.code} ${key}` : key
}

const revOf = (disk: DiskText | null | undefined): string | null => disk?.rev ?? null

const OPEN = new Set<TextDoc>()
const DRAFT_NOTES = {
  older: "editor.draftOlder",
  unread: "editor.draftUnread",
  unchecked: "editor.draftUnchecked",
} as const

export function moveDraft(from: string, to: string): void {
  DRAFTS.move(slotOf(from), slotOf(to))
  for (const doc of OPEN) if (doc.slot === slotOf(from)) doc.handOver(slotOf(to))
}

export async function savedFirst(key: string): Promise<TextState | "draft" | null> {
  const slot = slotOf(key)
  const open = [...OPEN].filter((doc) => doc.slot === slot)
  const [states] = await Promise.all([Promise.all(open.map((doc) => doc.settle())), DRAFTS.look()])
  const left = states.find(unsaved)
  if (left) return left
  return !states.some(({ phase }) => phase === "ready") && DRAFTS.has(slot) ? "draft" : null
}

export const unsaved = (s: TextState): boolean =>
  s.phase === "ready" && (s.conflict !== undefined || s.disk === null || s.text !== s.disk.text)

export const withKept = (said: string, kept?: string): string =>
  kept ? `${said} ${t("editor.keptCopy", { path: kept })}` : said

export class TextDoc {
  readonly state = createStore<TextState>({
    phase: "loading",
    text: "",
    disk: null,
    held: false,
    saving: false,
    outside: 0,
  })
  private timer: ReturnType<typeof setTimeout> | undefined
  private reading = false
  private restUntil = 0
  private mark = ""
  private repicked = false
  private epoch = 0
  private closed = false
  private told = false
  private owed: string | null = null
  private movedTo: string | null = null
  private toldLocked = false
  private sent: Sent | null = null
  private undoing: TextSnapshot | null = null
  private writing: Promise<void> = Promise.resolve()
  private left: Promise<unknown> | null = null
  readonly slot: string
  readonly editors = new Set<() => void>()

  constructor(
    readonly source: TextSource,
    private readonly drafts: Drafts = DRAFTS,
    private readonly onLeft?: () => void,
    private readonly onLocked?: () => void,
    private readonly onDraft?: (note: LoadNote) => void,
  ) {
    this.slot = slotOf(source.key)
  }

  get unstored(): Drafts["unstored"] {
    return this.drafts.unstored
  }

  private put(patch: Partial<TextState>): void {
    this.state.set({ ...this.state.get(), ...patch })
  }

  open(): () => void {
    this.closed = false
    this.told = false
    this.movedTo = null
    const leaving = [...OPEN].filter((one) => one !== this && one.closed && one.slot === this.slot)
    OPEN.add(this)
    if (leaving.length) {
      const late = new Promise((done) => setTimeout(done, LEAVING_MS))
      this.left = Promise.race([late, Promise.all(leaving.map((one) => one.settle()))])
    }
    void this.refresh()
    this.schedule()
    return () => {
      this.closed = true
      this.cancel()
      const settled = this.settle()
      this.keepNow()
      void settled.then(() => this.leave())
    }
  }

  handOver(to: string): void {
    this.told = true
    this.movedTo = to
  }

  keepNow(): void {
    this.drafts.flush()
  }

  private crossing(s: TextState): Sent | undefined {
    return s.phase === "ready" && this.sent !== null && !isSent(s.text, this.sent) ? this.sent : undefined
  }

  private pending(s = this.state.get()): boolean {
    return unsaved(s) || this.crossing(s) !== undefined
  }

  private holds(text: string): boolean {
    const s = this.state.get()
    return s.phase === "loading" || (this.pending(s) && s.text === text)
  }

  private leave(): void {
    if (!this.closed) return
    OPEN.delete(this)
    const text = this.pending() ? this.state.get().text : this.owed
    if (this.told || text === null) return
    const next = [...OPEN].find((doc) => doc.slot === this.slot && doc.holds(text))
    if (next) {
      next.owed = text
      return
    }
    this.told = true
    if (this.pending()) this.keepDraft()
    this.drafts.leave(this.slot)
    this.onLeft?.()
  }

  async refresh(): Promise<void> {
    const s = this.state.get()
    if (this.reading || s.saving) return
    this.reading = true
    if (this.left) await this.left
    this.left = null
    const epoch = this.epoch
    const known = s.phase === "ready" ? revOf(s.conflict ? s.conflict.disk : s.disk) : null
    const asked = Date.now()
    const drafts = s.phase === "ready" ? undefined : this.drafts.load(this.slot)
    try {
      const got = await this.source.read(known ?? undefined)
      if (got !== "unchanged" && s.phase === "ready")
        this.restUntil = Date.now() + restAfter(got?.text.length ?? 0, Date.now() - asked)
      const note = drafts && (await drafts)
      if (epoch !== this.epoch || got === "unchanged") return
      this.arrive(this.unmarked(got))
      if (note) this.onDraft?.(note)
      if (s.phase !== "ready" && this.drafts.missed(this.slot).length > 0) this.onDraft?.("missed")
    } catch (err) {
      if (epoch === this.epoch && this.state.get().phase !== "ready")
        this.put({ phase: "failed", error: requestErrorText(err) })
    } finally {
      this.reading = false
      if (epoch !== this.epoch && this.state.get().phase === "loading") void this.refresh()
    }
  }

  look(): void {
    if (Date.now() >= this.restUntil) void this.refresh()
  }

  async readAgain(): Promise<void> {
    await this.writing
    if (this.pending()) this.keepDraft()
    this.epoch++
    this.put({ phase: "loading" })
    await this.refresh()
  }

  private unmarked(disk: DiskText | null): DiskText | null {
    if (!disk || disk.readOnly) return disk
    this.mark = disk.text.startsWith(MARK) ? MARK : ""
    return this.mark ? { ...disk, text: disk.text.slice(MARK.length) } : disk
  }

  private adopt(disk: DiskText | null): void {
    const { outside } = this.state.get()
    this.sent = null
    this.drafts.delete(this.slot)
    this.put({
      phase: disk ? "ready" : "gone",
      text: disk?.text ?? "",
      disk,
      conflict: undefined,
      held: false,
      error: undefined,
      outside: outside + 1,
    })
  }

  private handIn(): void {
    for (const editor of this.editors) editor()
  }

  private arrive(disk: DiskText | null): void {
    if (!disk || disk.readOnly) this.handIn()
    const s = this.state.get()
    if (s.phase !== "ready") this.first(disk)
    else if (revOf(disk) === revOf(s.disk)) {
      if (s.conflict) this.put({ conflict: undefined })
      this.resume()
    } else if (!this.pending(s) && !isSent(disk?.text, this.sent)) this.adopt(disk)
    else this.meet(disk)
  }

  private meet(disk: DiskText | null, sent = this.sent, kept = this.state.get().conflict?.kept): void {
    if (!kept && disk && !disk.readOnly && (disk.text === this.state.get().text || isSent(disk.text, sent))) {
      this.saved(disk.text, disk.rev)
      this.resume()
    } else {
      this.put({ conflict: kept ? { disk, kept } : { disk } })
      if (kept) this.keepDraft()
      this.forgetSent(disk)
    }
  }

  private forgetSent(disk: DiskText | null): void {
    if (this.sent === null || disk?.readOnly === "encoding") return
    this.sent = null
    this.keepDraft()
  }

  private first(disk: DiskText | null): void {
    this.owed = null
    const draft = this.drafts.take(this.slot, disk)
    if (draft?.encoding && disk?.readOnly === "encoding" && this.source.pick && !this.repicked) {
      this.repicked = true
      this.source.pick(draft.encoding)
      void this.readAgain()
      return
    }
    const shown = disk?.readOnly ? undefined : disk?.text
    if (!draft || (!draft.kept && shown === draft.text && (draft.sent === undefined || draft.base !== revOf(disk)))) {
      this.adopt(disk)
      return
    }
    const landed = isSent(shown, draft.sent)
    this.sent = landed ? null : (draft.sent ?? null)
    const same = landed || draft.base === revOf(disk)
    this.put({
      phase: "ready",
      text: draft.text,
      disk: same ? disk : draft.base === null ? null : { text: "", rev: draft.base, encoding: draft.encoding },
      conflict: same ? undefined : { disk, kept: draft.kept },
      held: draft.held === "restored" && draft.base === null ? true : draft.held,
      error: undefined,
      outside: this.state.get().outside + 1,
    })
    if (!same) this.forgetSent(disk)
    this.schedule()
  }

  private keepDraft(): void {
    const s = this.state.get()
    const slot = this.movedTo ?? this.slot
    const draft = {
      text: s.text,
      base: revOf(s.disk),
      held: s.held,
      sent: this.crossing(s),
      encoding: s.disk?.encoding,
      kept: s.conflict?.kept,
    }
    if (this.pending(s)) this.drafts.set(slot, draft, s.conflict ? undefined : s.disk?.text)
    else if (this.movedTo === null) this.drafts.delete(slot)
  }

  edit(text: string): void {
    const s = this.state.get()
    if (s.phase !== "ready" || text === s.text) return
    this.put({ text, held: false })
    this.keepDraft()
    this.schedule()
  }

  private cancel(): void {
    clearTimeout(this.timer)
    this.timer = undefined
  }

  private schedule(asked?: number): void {
    this.cancel()
    const s = this.state.get()
    const ms = asked ?? (s.text.length > LONG_CHARS ? SAVE_LONG_AFTER_MS : SAVE_AFTER_MS)
    if (this.closed || s.conflict || s.held === true || s.disk?.readOnly || !this.pending(s)) return
    this.timer = setTimeout(() => {
      this.timer = undefined
      void this.save()
    }, ms)
  }

  private resume(): void {
    if (this.timer === undefined) this.schedule()
  }

  private saved(text: string, rev: string): void {
    this.sent = null
    const { conflict, disk } = this.state.get()
    const encoding = (conflict ? conflict.disk : disk)?.encoding
    const now = encoding ? { text, rev, encoding } : { text, rev }
    this.put({ disk: now, conflict: undefined, held: false, error: undefined })
    this.keepDraft()
  }

  async save(): Promise<void> {
    const s = this.state.get()
    if (this.movedTo !== null || s.conflict || s.held === true || s.disk?.readOnly || !this.pending(s)) return
    if (s.held === "restored") {
      const may = await this.drafts.mayRestore(this.slot)
      if (this.state.get() !== s) return this.save()
      if (may !== "yes") return this.ask(may)
    }
    if (this.crossing(s) && !(await this.landed())) return
    await this.write(revOf(this.state.get().disk))
  }

  private async landed(): Promise<boolean> {
    const epoch = this.epoch
    try {
      const got = await this.source.read(revOf(this.state.get().disk) ?? undefined)
      if (epoch !== this.epoch) return false
      if (got !== "unchanged") this.arrive(this.unmarked(got))
    } catch (err) {
      if (epoch === this.epoch) this.put({ error: requestErrorText(err), refused: false })
      this.schedule(RETRY_MS)
      return false
    }
    const s = this.state.get()
    return !s.conflict && !s.disk?.readOnly && this.pending(s)
  }

  private async ask(why: "touched" | "unmarked"): Promise<void> {
    const { disk } = this.state.get()
    if (why === "unmarked") this.put({ held: true, disk: { text: "", rev: "" }, conflict: { disk } })
    else {
      this.put({ held: true })
      await this.refresh()
    }
  }

  async settle(): Promise<TextState> {
    this.handIn()
    await this.writing
    for (let i = 0; i < SETTLE_TRIES; i++) {
      const s = this.state.get()
      if (!this.pending(s) || s.conflict || s.held || (i > 0 && s.error)) break
      await this.save()
    }
    return this.state.get()
  }

  private write(base: string | null): Promise<void> {
    if (!this.state.get().saving) this.writing = this.send(base)
    return this.writing
  }

  private async send(base: string | null): Promise<void> {
    const { text } = this.state.get()
    this.cancel()
    this.epoch++
    this.put({ saving: true })
    const before = this.sent
    this.sent = text
    let failed = false
    let refused = false
    try {
      const done = await this.source.write(text.startsWith(MARK) ? text : this.mark + text, base)
      if ("rev" in done) {
        this.saved(text, done.rev)
        if (done.locked && !this.toldLocked) this.onLocked?.()
        this.toldLocked ||= done.locked === true
      } else {
        this.sent = before
        this.meet(this.unmarked(done.conflict), before, done.kept)
      }
    } catch (err) {
      failed = true
      refused = err instanceof TextRefused
      if (refused) this.sent = before
      this.put({ error: requestErrorText(err), refused })
    }
    this.epoch++
    this.put({ saving: false })
    if (this.undoing) return this.undoReload(this.undoing)
    if (!failed && this.closed) return this.save()
    if (!refused || this.state.get().text !== text) this.schedule(failed && !refused ? RETRY_MS : undefined)
  }

  async overwrite(): Promise<void> {
    const { conflict } = this.state.get()
    if (conflict) await this.write(revOf(conflict.disk))
  }

  keepMine(): void {
    const { conflict } = this.state.get()
    if (!conflict || conflict.disk?.readOnly) return
    this.put({ disk: conflict.disk, conflict: undefined, held: true })
    this.keepDraft()
  }

  reload(): TextSnapshot | null {
    const { conflict, text, disk } = this.state.get()
    if (!conflict) return null
    this.adopt(conflict.disk)
    return { text, disk }
  }

  undoReload(before: TextSnapshot): void {
    const s = this.state.get()
    this.undoing = s.saving ? before : null
    if (this.undoing) return
    this.put({
      phase: "ready",
      ...before,
      conflict: revOf(s.disk) === revOf(before.disk) ? undefined : { disk: s.disk },
      held: false,
      outside: s.outside + 1,
    })
    this.keepDraft()
    this.schedule()
  }
}

export function useTextDoc(source: TextSource, shown: boolean): { doc: TextDoc; state: TextState } {
  const doc = useMemo(
    () =>
      new TextDoc(
        source,
        DRAFTS,
        () => toast(t("editor.left", { name: source.name }), "error", undefined, undefined, source.key),
        () => toast(t("editor.locked", { name: source.name })),
        (note) =>
          note === "missed"
            ? tellMissed(source.name, slotOf(source.key), DRAFTS)
            : toast(t(DRAFT_NOTES[note], { name: source.name }), "error"),
      ),
    [source],
  )
  const state = useStore(doc.state)
  const back = shown && state.phase === "ready"
  useEffect(() => doc.open(), [doc])
  useEffect(() => {
    if (!shown) return
    void doc.refresh()
    return everyVisible(POLL_MS, () => doc.look())
  }, [doc, shown])
  useEffect(() => {
    if (back) dismissToastsAbout(source.key)
  }, [source, back])
  return { doc, state }
}
