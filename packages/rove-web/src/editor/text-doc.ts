import { useEffect, useMemo } from "react"
import type { DiskText, TextWrite } from "rove-bridge/protocol"
import { BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { everyVisible } from "../lib/every-visible.ts"
import { requestErrorText } from "../lib/request-error.ts"
import { currentComputer } from "../machines/computers.ts"
import { createStore, useStore } from "../store.ts"
import { toast } from "../ui.ts"
import { DRAFTS, type Drafts } from "./text-drafts.ts"

export interface TextSource {
  readonly key: string
  readonly name: string
  read(known?: string): Promise<DiskText | "unchanged" | null>
  write(text: string, base: string | null, force?: boolean): Promise<TextWrite>
}

export interface TextState {
  readonly phase: "loading" | "ready" | "gone" | "failed"
  readonly text: string
  readonly disk: DiskText | null
  readonly conflict?: { readonly disk: DiskText | null; readonly kept?: string }
  readonly held: boolean
  readonly saving: boolean
  readonly locked: boolean
  readonly error?: string
  readonly outside: number
}

export interface TextSnapshot {
  readonly text: string
  readonly disk: DiskText | null
}

const SAVE_AFTER_MS = 800
const RETRY_MS = 5000
const POLL_MS = 2000
const LEAVING_MS = 2000
const SETTLE_TRIES = 5

const slotOf = (key: string): string => {
  const computer = currentComputer()
  return computer ? `${computer.server} ${computer.code} ${key}` : key
}

const revOf = (disk: DiskText | null | undefined): string | null => disk?.rev ?? null

const OPEN = new Set<TextDoc>()

export function moveDraft(from: string, to: string): void {
  DRAFTS.move(slotOf(from), slotOf(to))
  for (const doc of OPEN) if (doc.slot === slotOf(from)) doc.handOver(slotOf(to))
}

export async function savedFirst(key: string): Promise<TextState | "draft" | null> {
  const slot = slotOf(key)
  const open = [...OPEN].filter((doc) => doc.slot === slot)
  const states = await Promise.all(open.map((doc) => doc.settle()))
  const left = states.find(unsaved)
  if (left) return left
  return !states.some(({ phase }) => phase === "ready") && DRAFTS.has(slot) ? "draft" : null
}

export const unsaved = (s: TextState): boolean =>
  s.phase === "ready" && (s.conflict !== undefined || s.disk === null || (!s.disk.readOnly && s.text !== s.disk.text))

export const withKept = (said: string, kept?: string): string =>
  kept ? `${said} ${t("editor.keptCopy", { path: kept })}` : said

export class TextDoc {
  readonly state = createStore<TextState>({
    phase: "loading",
    text: "",
    disk: null,
    held: false,
    saving: false,
    locked: false,
    outside: 0,
  })
  private timer: ReturnType<typeof setTimeout> | undefined
  private reading = false
  private epoch = 0
  private closed = false
  private told = false
  private owed: string | null = null
  private movedTo: string | null = null
  private force = false
  private sent: string | null = null
  private undoing: TextSnapshot | null = null
  private writing: Promise<void> = Promise.resolve()
  private left: Promise<unknown> | null = null
  readonly slot: string

  constructor(
    readonly source: TextSource,
    private readonly drafts: Drafts = DRAFTS,
    private readonly onLeft?: () => void,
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
      void this.settle().then(() => this.leave())
    }
  }

  handOver(to: string): void {
    this.told = true
    this.movedTo = to
  }

  keepNow(): void {
    this.drafts.flush()
  }

  private crossing(s: TextState): string | undefined {
    return s.phase === "ready" && this.sent !== null && this.sent !== s.text ? this.sent : undefined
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
    try {
      const got = await this.source.read(known ?? undefined)
      if (epoch === this.epoch && got !== "unchanged") this.arrive(got)
    } catch (err) {
      if (epoch === this.epoch && this.state.get().phase !== "ready")
        this.put({ phase: "failed", error: requestErrorText(err) })
    } finally {
      this.reading = false
    }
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
      locked: false,
      error: undefined,
      outside: outside + 1,
    })
  }

  private arrive(disk: DiskText | null): void {
    const s = this.state.get()
    if (s.phase !== "ready") this.first(disk)
    else if (revOf(disk) === revOf(s.disk)) {
      if (s.conflict) this.put({ conflict: undefined })
      this.resume()
    } else if (!this.pending(s) && disk?.text !== this.sent) this.adopt(disk)
    else this.meet(disk)
  }

  private meet(disk: DiskText | null, sent = this.sent, kept = this.state.get().conflict?.kept): void {
    if (!kept && disk && !disk.readOnly && (disk.text === this.state.get().text || disk.text === sent)) {
      this.saved(disk.text, disk.rev)
      this.resume()
    } else this.put({ conflict: kept ? { disk, kept } : { disk } })
  }

  private first(disk: DiskText | null): void {
    this.owed = null
    const draft = this.drafts.take(this.slot)
    const shown = disk?.readOnly ? undefined : disk?.text
    if (!draft || (shown === draft.text && draft.sent === undefined)) {
      this.adopt(disk)
      return
    }
    const landed = draft.sent !== undefined && shown === draft.sent
    this.sent = landed ? null : (draft.sent ?? null)
    const same = landed || draft.base === revOf(disk)
    this.put({
      phase: "ready",
      text: draft.text,
      disk: same ? disk : draft.base === null ? null : { text: "", rev: draft.base },
      conflict: same ? undefined : { disk },
      held: draft.held,
      error: undefined,
      outside: this.state.get().outside + 1,
    })
    this.schedule()
  }

  private keepDraft(): void {
    const s = this.state.get()
    const slot = this.movedTo ?? this.slot
    if (this.pending(s))
      this.drafts.set(slot, { text: s.text, base: revOf(s.disk), held: s.held, sent: this.crossing(s) })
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

  private schedule(ms = SAVE_AFTER_MS): void {
    this.cancel()
    const s = this.state.get()
    if (this.closed || s.conflict || s.held || s.locked || !this.pending(s)) return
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
    this.put({ disk: { text, rev }, conflict: undefined, held: false, locked: false, error: undefined })
    this.keepDraft()
  }

  async save(): Promise<void> {
    const s = this.state.get()
    if (this.movedTo === null && !s.conflict && !s.held && !s.locked && this.pending(s)) await this.write(revOf(s.disk))
  }

  async settle(): Promise<TextState> {
    await this.writing
    for (let i = 0; i < SETTLE_TRIES; i++) {
      const s = this.state.get()
      if (!this.pending(s) || s.conflict || s.held || s.locked || (i > 0 && s.error)) break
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
    try {
      const done = await this.source.write(text, base, this.force)
      if ("rev" in done) this.saved(text, done.rev)
      else {
        this.sent = before
        this.meet(done.conflict, before, done.kept)
      }
    } catch (err) {
      failed = true
      const locked = err instanceof BridgeRequestError && err.code === "FILE_READ_ONLY"
      const seen = this.state.get().conflict?.disk
      this.put({
        locked,
        error: locked ? undefined : requestErrorText(err),
        ...(locked && seen ? { disk: seen, conflict: undefined } : {}),
      })
      if (locked) {
        this.sent = before
        this.keepDraft()
      }
    }
    this.epoch++
    this.put({ saving: false })
    if (this.undoing) return this.undoReload(this.undoing)
    if (!failed && this.closed) return this.save()
    this.schedule(failed ? RETRY_MS : undefined)
  }

  async saveAnyway(): Promise<void> {
    this.force = true
    this.put({ locked: false, held: false })
    await this.save()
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
    () => new TextDoc(source, DRAFTS, () => toast(t("editor.left", { name: source.name }), "error")),
    [source],
  )
  useEffect(() => doc.open(), [doc])
  useEffect(() => {
    if (!shown) return
    void doc.refresh()
    return everyVisible(POLL_MS, () => void doc.refresh())
  }, [doc, shown])
  return { doc, state: useStore(doc.state) }
}
