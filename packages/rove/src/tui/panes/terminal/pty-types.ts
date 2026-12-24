import { parse } from "@ansi-tools/parser"
import type { FirstPrompt } from "@sma1lboy/rove-core/engine/session/first-prompt.ts"
import type { TerminalStyleRewrite } from "@sma1lboy/rove-core/types/terminal-presentation.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { resolveSessionShell } from "@sma1lboy/rove-daemon/daemon/infra/platform-shell.js"
import type { TerminalDefaultColors } from "@sma1lboy/rove-daemon/daemon/tasks/terminal-colors.ts"
import type { MouseTransition, TerminalInputModes } from "./keys-pure"
import type { SessionRecovery } from "./session-recovery"
import type { Chunk } from "./sgr"
import type { RowWrapFlags } from "./terminal-wrap"

export type TerminalRow = readonly Chunk[]

export type TerminalRefreshScheduler = (refresh: () => void) => () => void

export type TaskPtyOpts = {
  scheduleRefresh?: TerminalRefreshScheduler
  cwd: string
  taskId: string
  machine?: string
  cols?: number
  rows?: number
  defaultColors?: TerminalDefaultColors
  alternateScreenStyleRewrites?: readonly TerminalStyleRewrite[]
  scrollback?: number
  shell?: string
  command?: readonly string[]
  initialInput?: string
  firstMessage?: FirstPrompt
  engineBin?: string
  engineVendor?: VendorId
  restore?: ParkedScreen
}

export type ParkedScreen = {
  readonly serialized: string
  readonly title: string | null
  readonly cursorHidden: boolean
  readonly cols: number
  readonly rows: number
  readonly byteOffset: number
  readonly pid: number | null
}

export type PtyDetachOpts = {
  readonly parked?: boolean
  readonly parkedScreenBytes?: number
}

export type TerminalSnapshotWindow = {
  readonly epoch: number
  readonly startLine: number
}

export type DataListener = (
  rows: readonly TerminalRow[],
  cursor: CursorPos | null,
  window: TerminalSnapshotWindow | null,
  wrapped?: RowWrapFlags,
) => void

export type CursorPos = { x: number; y: number }

export interface TaskPtyLike {
  onRecovery?: (listener: (state: SessionRecovery) => void) => () => void
  currentRecovery?: () => SessionRecovery

  readonly taskId: string
  readonly cwd: string
  readonly killed: boolean

  write(data: string): void
  inputModes(): TerminalInputModes
  paste(text: string): void
  onData(cb: DataListener): () => void
  onExit(cb: () => void): () => void
  onTitleChange(cb: (title: string) => void): () => void
  onClipboardWrite?(cb: (text: string) => void): () => void
  readonly shellPid?: number | null
  wheel(direction: "up" | "down", col: number, row: number, shift?: boolean): boolean
  click(
    kind: MouseTransition,
    button: 0 | 1 | 2,
    col: number,
    row: number,
    modifiers?: { shift?: boolean; alt?: boolean; ctrl?: boolean },
  ): boolean
  readonly appOwnsMouse?: boolean
  resize(cols: number, rows: number): void
  readonly size?: { cols: number; rows: number }
  capture(): readonly TerminalRow[]
  captureCursor(): CursorPos | null
  captureWindow(): TerminalSnapshotWindow | null
  captureWrapped?(): RowWrapFlags
  kill(): void
  detach?(opts?: PtyDetachOpts): void
  unwatchedSinceMs?(): number | null
  lastOutputAtMs?(): number | null
  capturePark?(): ParkedScreen | null
  deadOnAttach?: boolean
  readonly lostMachine?: string
}

export const DEFAULT_COLS = 80
export const DEFAULT_ROWS = 24
export const PIPE_SCROLLBACK_LIMIT = 200_000

export function defaultShell(): string {
  return resolveSessionShell()
}

export function extractOscTitle(chunk: string): string | null {
  let title: string | null = null
  for (const code of parse(chunk)) {
    if (code.type === "OSC" && (code.command === "0" || code.command === "2") && code.params[0]) {
      title = code.params[0]
    }
  }
  return title
}

export function resolveArgv(opts: TaskPtyOpts): string[] {
  if (opts.command && opts.command.length > 0) return [...opts.command]
  return [opts.shell ?? defaultShell()]
}

export function subscribePtyExit(killed: boolean, listeners: Set<() => void>, cb: () => void): () => void {
  if (killed) {
    cb()
    return () => {}
  }
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}

export function subscribePtyTitle(
  currentTitle: string | null,
  listeners: Set<(title: string) => void>,
  cb: (title: string) => void,
): () => void {
  listeners.add(cb)
  if (currentTitle) {
    try {
      cb(currentTitle)
    } catch {}
  }
  return () => {
    listeners.delete(cb)
  }
}
