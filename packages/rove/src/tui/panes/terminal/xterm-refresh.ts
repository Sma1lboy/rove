import { osc52Text } from "@sma1lboy/rove-core/lib/pure/osc52.ts"
import type { TerminalStyleRewrite } from "@sma1lboy/rove-core/types/terminal-presentation.ts"
import {
  DEFAULT_TERMINAL_COLORS,
  type TerminalDefaultColors,
  formatDefaultColorReply,
  parseTerminalDefaultColors,
} from "@sma1lboy/rove-daemon/daemon/tasks/terminal-colors.ts"
import type { Terminal as XtermHeadless } from "@xterm/headless"
import type { CellPixelSize } from "../../lib/cell-pixel-size"
import type { CursorPos, TerminalRow } from "./pty-types"
import { type XtermLineLike, xtermLineMatchesChunks } from "./xterm-chunks"

export function wireXtermChannels(
  term: XtermHeadless,
  hooks: { onReply(data: string): void; onTitle(title: string): void },
): void {
  term.onData(hooks.onReply)
  term.onTitleChange(hooks.onTitle)
}

export function wireXtermClipboardWrites(term: XtermHeadless, onWrite: (text: string) => void): void {
  term.parser.registerOscHandler(52, (payload) => {
    const text = osc52Text(payload)
    if (text) onWrite(text)
    return true
  })
}

export function wireXtermDefaultColorQueries(
  term: XtermHeadless,
  colors: TerminalDefaultColors | undefined,
  reply: (data: string) => void,
): void {
  const resolved = parseTerminalDefaultColors(colors) ?? DEFAULT_TERMINAL_COLORS
  for (const slot of [10, 11] as const) {
    term.parser.registerOscHandler(slot, (payload) => {
      if (payload !== "?") return false
      reply(formatDefaultColorReply(slot, resolved))
      return true
    })
  }
}

export function wireXtermCellSizeQuery(
  term: XtermHeadless,
  cellPixelSize: () => CellPixelSize | null,
  reply: (data: string) => void,
): void {
  term.parser.registerCsiHandler({ final: "t" }, (params) => {
    if (params.length !== 1 || params[0] !== 16) return false
    const size = cellPixelSize()
    if (!size) return false
    reply(`\x1b[6;${size.height};${size.width}t`)
    return true
  })
}

export type SnapshotMeta = {
  type: "normal" | "alternate"
  baseY: number
  length: number
  start: number
}

type DirtyRows = { kind: "all" } | { kind: "range"; start: number; end: number }
type Disposable = { dispose(): void }

type ActiveBufferLike = {
  type: "normal" | "alternate"
  baseY: number
  cursorX: number
  cursorY: number
  length: number
  getLine(index: number): XtermLineLike | undefined
}

export class XtermRefreshTracker {
  private dirty: DirtyRows | null = null
  private readonly subscription: Disposable | null
  private readonly synchronizedCursorSubscription: Disposable
  private lastSynchronizedCursor: CursorPos | null = null
  readonly supported: boolean

  constructor(term: XtermHeadless) {
    this.synchronizedCursorSubscription = term.parser.registerCsiHandler({ prefix: "?", final: "l" }, (params) => {
      if (params.includes(2026)) {
        const active = term.buffer.active
        this.lastSynchronizedCursor = { x: active.cursorX, y: active.baseY + active.cursorY }
      }
      return false
    })
    const event = (
      term as unknown as {
        _core?: {
          _inputHandler?: {
            onRequestRefreshRows?: (listener: (range: { start: number; end: number } | undefined) => void) => Disposable
          }
        }
      }
    )._core?._inputHandler?.onRequestRefreshRows
    if (!event) {
      this.supported = false
      this.subscription = null
      return
    }
    this.supported = true
    this.subscription = event((range) => {
      if (!range) {
        this.dirty = { kind: "all" }
        return
      }
      if (!this.dirty) this.dirty = { kind: "range", start: range.start, end: range.end }
      else if (this.dirty.kind === "range") {
        this.dirty.start = Math.min(this.dirty.start, range.start)
        this.dirty.end = Math.max(this.dirty.end, range.end)
      }
    })
  }

  markAll(): void {
    this.dirty = { kind: "all" }
  }

  get synchronizedCursor(): CursorPos | null {
    return this.lastSynchronizedCursor
  }

  peek(): DirtyRows | null {
    return this.dirty
  }

  clear(): void {
    this.dirty = null
  }

  dispose(): void {
    this.subscription?.dispose()
    this.synchronizedCursorSubscription.dispose()
  }
}

export function snapshotMeta(active: ActiveBufferLike, viewportRows: number, scrollbackRows: number): SnapshotMeta {
  return {
    type: active.type,
    baseY: active.baseY,
    length: active.length,
    start: Math.max(0, active.length - (viewportRows + scrollbackRows)),
  }
}

function sameMeta(a: SnapshotMeta, b: SnapshotMeta): boolean {
  return a.type === b.type && a.baseY === b.baseY && a.length === b.length && a.start === b.start
}

export interface FrozenScrollback {
  readonly baseY: number
  readonly absBase: number
  readonly cache: { get(key: number): TerminalRow | undefined }
}

export function dirtyRowsMatchSnapshot(
  active: ActiveBufferLike,
  snapshot: readonly TerminalRow[],
  previousMeta: SnapshotMeta | null,
  currentMeta: SnapshotMeta,
  dirty: DirtyRows | null,
  cursorHidden: boolean,
  frozen: FrozenScrollback | null = null,
  styleRewrites?: readonly TerminalStyleRewrite[],
): boolean {
  if (!previousMeta || !sameMeta(previousMeta, currentMeta) || !dirty) return false
  let first = currentMeta.start
  let last = currentMeta.length - 1
  if (dirty.kind === "range") {
    first = Math.max(first, active.baseY + dirty.start)
    last = Math.min(last, active.baseY + dirty.end)
  }
  const cursorY = active.baseY + active.cursorY
  for (let y = last; y >= first; y--) {
    const row = snapshot[y - currentMeta.start]
    if (!row) return false
    if (frozen && y < frozen.baseY && frozen.cache.get(frozen.absBase + y) === row) continue
    const minLast = !cursorHidden && y === cursorY ? active.cursorX - 1 : -1
    if (!xtermLineMatchesChunks(active.getLine(y), row, minLast, styleRewrites)) return false
  }
  return true
}

export function xtermSynchronizedOutput(term: XtermHeadless): boolean {
  try {
    return term.modes.synchronizedOutputMode === true
  } catch {
    return false
  }
}

export function xtermCursorHidden(term: XtermHeadless): boolean {
  try {
    return (
      (
        term as unknown as {
          _core?: { coreService?: { isCursorHidden?: boolean } }
        }
      )._core?.coreService?.isCursorHidden === true
    )
  } catch {
    return false
  }
}
