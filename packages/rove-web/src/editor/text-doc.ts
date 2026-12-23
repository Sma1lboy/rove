import { useEffect, useMemo } from "react"
import type { DiskText, TextWrite } from "rove-bridge/protocol"
import { everyVisible } from "../lib/every-visible.ts"
import { requestErrorText } from "../lib/request-error.ts"
import { currentComputer } from "../machines/computers.ts"
import { createStore, useStore } from "../store.ts"
import { DRAFTS, type Drafts } from "./text-drafts.ts"

export interface TextSource {
  readonly key: string
  readonly name: string
  read(known?: string): Promise<DiskText | "unchanged" | null>
  write(text: string, base: string | null): Promise<TextWrite>
}

export interface TextState {
  readonly phase: "loading" | "ready" | "gone" | "failed"
  readonly text: string
  readonly disk: DiskText | null
  readonly conflict?: { readonly disk: DiskText | null }
  readonly held: boolean
  readonly saving: boolean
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

const slotOf = (key: string): string => {
  const computer = currentComputer()
  return computer ? `${computer.server} ${computer.code} ${key}` : key
}

export const moveDraft = (from: string, to: string): void => DRAFTS.move(slotOf(from), slotOf(to))

const revOf = (disk: DiskText | null | undefined): string | null => disk?.rev ?? null

export const unsaved = (s: TextState): boolean =>
  s.phase === "ready" && (s.conflict !== undefined || s.disk === null || (!s.disk.readOnly && s.text !== s.disk.text))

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
  private epoch = 0
  private closed = false
  private sent: string | null = null
  private undoing: TextSnapshot | null = null
  private readonly slot: string

  constructor(
    readonly source: TextSource,
    private readonly drafts: Drafts = DRAFTS,
  ) {
    this.slot = slotOf(source.key)
  }

  private put(patch: Partial<TextState>): void {
    this.state.set({ ...this.state.get(), ...patch })
  }

  open(): () => void {
    this.closed = false
    void this.refresh()
    this.schedule()
    return () => {
      this.closed = true
      this.cancel()
      void this.save()
    }
  }

  async refresh(): Promise<void> {
    const s = this.state.get()
    if (this.reading || s.saving) return
    this.reading = true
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

  private arrive(disk: DiskText | null): void {
    const s = this.state.get()
    if (s.phase !== "ready") this.first(disk)
    else if (revOf(disk) === revOf(s.disk)) {
      if (s.conflict) this.put({ conflict: undefined })
      this.resume()
    } else if (!unsaved(s)) this.adopt(disk)
    else this.meet(disk)
  }

  private meet(disk: DiskText | null, sent = this.sent): void {
    if (disk && !disk.readOnly && (disk.text === this.state.get().text || disk.text === sent)) {
      this.saved(disk.text, disk.rev)
      this.resume()
    } else this.put({ conflict: { disk } })
  }

  private first(disk: DiskText | null): void {
    const draft = this.drafts.take(this.slot)
    if (!draft || (disk && !disk.readOnly && disk.text === draft.text)) {
      this.adopt(disk)
      return
    }
    const same = draft.base === revOf(disk)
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
    if (unsaved(s)) this.drafts.set(this.slot, { text: s.text, base: revOf(s.disk), held: s.held })
    else this.drafts.delete(this.slot)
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
    if (this.closed || s.conflict || s.held || !unsaved(s)) return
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
    this.put({ disk: { text, rev }, conflict: undefined, held: false, error: undefined })
    this.keepDraft()
  }

  async save(): Promise<void> {
    const s = this.state.get()
    if (!s.conflict && !s.held && unsaved(s)) await this.write(revOf(s.disk))
  }

  private async write(base: string | null): Promise<void> {
    const { saving, text } = this.state.get()
    if (saving) return
    this.cancel()
    this.epoch++
    this.put({ saving: true })
    const before = this.sent
    this.sent = text
    let failed = false
    try {
      const done = await this.source.write(text, base)
      if ("rev" in done) this.saved(text, done.rev)
      else this.meet(done.conflict, before)
    } catch (err) {
      failed = true
      this.put({ error: requestErrorText(err) })
    }
    this.epoch++
    this.put({ saving: false })
    if (this.undoing) return this.undoReload(this.undoing)
    if (!failed && this.closed) return this.save()
    this.schedule(failed ? RETRY_MS : undefined)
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
  const doc = useMemo(() => new TextDoc(source), [source])
  useEffect(() => doc.open(), [doc])
  useEffect(() => {
    if (!shown) return
    void doc.refresh()
    return everyVisible(POLL_MS, () => void doc.refresh())
  }, [doc, shown])
  return { doc, state: useStore(doc.state) }
}
