import { profileSpan, profileTick } from "@sma1lboy/rove-core/lib/node/process/render-profile.ts"
import { persistedScrollbackRows } from "@sma1lboy/rove-core/state/prefs/scrollback.ts"
import { Unicode11Addon } from "@xterm/addon-unicode11"
import { Terminal as XtermHeadless } from "@xterm/headless"
import { hostTargetFps } from "../../lib/host-render-options"
import { terminalGraphics } from "../../lib/terminal-graphics"
import type { MouseTransition, TerminalInputModes } from "./keys-pure"
import { KittyGraphicsFilter } from "./kitty-graphics"
import { PtyListeners } from "./pty-listeners"
import {
  type CursorPos,
  DEFAULT_COLS,
  DEFAULT_ROWS,
  type DataListener,
  type TaskPtyLike,
  type TaskPtyOpts,
  type TerminalRefreshScheduler,
  type TerminalRow,
  type TerminalSnapshotWindow,
} from "./pty-types"
import { XtermSnapshotEngine } from "./pty-xterm-snapshot"
import type { RowWrapFlags } from "./terminal-wrap"
import { appOwnsMouse, mouseButtonSequence, readInputModes, wheelSequence } from "./xterm-input-modes"
import {
  XtermRefreshTracker,
  wireXtermCellSizeQuery,
  wireXtermChannels,
  wireXtermClipboardWrites,
  wireXtermDefaultColorQueries,
} from "./xterm-refresh"

export const SNAPSHOT_COALESCE_MS = Math.round(1000 / hostTargetFps())

export abstract class XtermTaskPty implements TaskPtyLike {
  readonly taskId: string
  readonly cwd: string
  protected readonly term: XtermHeadless
  private readonly listeners = new PtyListeners()
  private snapshot: readonly TerminalRow[] = []
  private cursor: CursorPos | null = null
  private snapshotWindow: TerminalSnapshotWindow | null = null
  private snapshotWrapped: RowWrapFlags = []
  private snapshotDirty = false
  private readonly snapshotEngine: XtermSnapshotEngine
  private _title: string | null = null
  private _unwatchedSince: number | null = Date.now()
  private _killed = false
  private replaysPending = 0
  protected cols: number
  protected rows: number
  private cancelRefresh: (() => void) | null = null
  private readonly scheduleRefresh: TerminalRefreshScheduler | undefined
  private lastRefreshAt = 0
  private readonly refreshTracker: XtermRefreshTracker
  private readonly scrollbackRows: number
  private readonly graphicsFilter = new KittyGraphicsFilter()

  constructor(opts: TaskPtyOpts, options: { respondToDefaultColorQueries?: boolean } = {}) {
    this.taskId = opts.taskId
    this.cwd = opts.cwd
    this.scheduleRefresh = opts.scheduleRefresh
    this.cols = opts.cols ?? DEFAULT_COLS
    this.rows = opts.rows ?? DEFAULT_ROWS
    if (opts.restore?.title) this._title = opts.restore.title
    this.scrollbackRows = opts.scrollback ?? persistedScrollbackRows()
    this.term = new XtermHeadless({
      allowProposedApi: true,
      cols: this.cols,
      rows: this.rows,
      scrollback: this.scrollbackRows,
      windowOptions: { getCellSizePixels: true },
    })
    this.snapshotEngine = new XtermSnapshotEngine(opts.alternateScreenStyleRewrites)
    this.term.loadAddon(new Unicode11Addon())
    this.term.unicode.activeVersion = "11"
    this.refreshTracker = new XtermRefreshTracker(this.term)

    const reply = (data: string): void => {
      if (this._killed || this.replaysPending > 0) return
      try {
        this.transportWrite(data)
      } catch {}
    }
    wireXtermChannels(this.term, {
      onReply: reply,
      onTitle: (title) => {
        if (!title || title === this._title) return
        this._title = title
        this.listeners.publishTitle(title)
      },
    })
    wireXtermClipboardWrites(this.term, (text) => {
      if (!this._killed && this.replaysPending === 0) this.listeners.publishClipboard(text)
    })
    if (options.respondToDefaultColorQueries !== false) {
      wireXtermDefaultColorQueries(this.term, opts.defaultColors, reply)
    }
    wireXtermCellSizeQuery(this.term, () => terminalGraphics()?.cellPixelSize ?? null, reply)
  }

  protected abstract transportWrite(data: string): void
  protected abstract transportResize(cols: number, rows: number): void
  protected abstract transportKill(): void

  get killed(): boolean {
    return this._killed
  }

  write(data: string): void {
    if (this._killed || data.length === 0) return
    try {
      this.transportWrite(data)
    } catch {
      this.markDead(false)
    }
  }

  inputModes(): TerminalInputModes {
    return readInputModes(this.term)
  }

  onExit(cb: () => void): () => void {
    if (this._killed) {
      cb()
      return () => {}
    }
    return this.listeners.addExit(cb)
  }

  onTitleChange(cb: (title: string) => void): () => void {
    const off = this.listeners.addTitle(cb)
    if (this._title) {
      try {
        cb(this._title)
      } catch {}
    }
    return off
  }

  onClipboardWrite(cb: (text: string) => void): () => void {
    return this.listeners.addClipboard(cb)
  }

  paste(text: string): void {
    if (this._killed || text.length === 0) return
    let bracketed = false
    try {
      bracketed = this.term.modes.bracketedPasteMode === true
    } catch {}
    this.write(bracketed ? `\x1b[200~${text}\x1b[201~` : text)
  }

  wheel(direction: "up" | "down", col: number, row: number, shift = false): boolean {
    return this.emit(this._killed ? null : wheelSequence(this.term, direction, col, row, shift))
  }

  click(
    kind: MouseTransition,
    button: 0 | 1 | 2,
    col: number,
    row: number,
    modifiers?: { shift?: boolean; alt?: boolean; ctrl?: boolean },
  ): boolean {
    return this.emit(this._killed ? null : mouseButtonSequence(this.term, kind, button, col, row, modifiers))
  }

  private emit(seq: string | null): boolean {
    if (seq === null) return false
    this.write(seq)
    return true
  }

  get appOwnsMouse(): boolean {
    return this._killed ? false : appOwnsMouse(this.term)
  }

  onData(cb: DataListener): () => void {
    this.ensureFreshSnapshot()
    const off = this.listeners.addData(cb)
    this._unwatchedSince = null
    if (this.snapshot.length > 0) {
      try {
        cb(this.snapshot, this.cursor, this.snapshotWindow, this.snapshotWrapped)
      } catch {}
    }
    return () => {
      off()
      if (this.listeners.dataCount === 0) {
        if (this.cancelRefresh) this.snapshotDirty = true
        this.cancelQueuedRefresh()
        if (this._unwatchedSince === null) this._unwatchedSince = Date.now()
      }
    }
  }

  unwatchedSinceMs(): number | null {
    return this._unwatchedSince
  }

  protected get windowTitle(): string | null {
    return this._title
  }

  protected get scrollback(): number {
    return this.scrollbackRows
  }

  protected resizeEmulator(cols: number, rows: number): void {
    this.cols = cols
    this.rows = rows
    this.term.resize(cols, rows)
    this.invalidateScrollbackCache()
    this.refreshTracker.markAll()
  }

  get size(): { cols: number; rows: number } {
    return { cols: this.cols, rows: this.rows }
  }

  resize(cols: number, rows: number): void {
    if (this._killed) return
    this.cols = cols
    this.rows = rows
    try {
      this.term.resize(cols, rows)
      this.invalidateScrollbackCache()
      this.transportResize(cols, rows)
      this.refreshTracker.markAll()
      this.refreshSnapshot()
    } catch {
      this.markDead(false)
    }
  }

  private invalidateScrollbackCache(): void {
    this.snapshotEngine.invalidate()
    this.snapshotWindow = null
  }
  capture(): readonly TerminalRow[] {
    this.ensureFreshSnapshot()
    return this.snapshot
  }

  captureCursor(): CursorPos | null {
    this.ensureFreshSnapshot()
    return this.cursor
  }

  captureWindow(): TerminalSnapshotWindow | null {
    this.ensureFreshSnapshot()
    return this.snapshotWindow
  }

  captureWrapped(): RowWrapFlags {
    this.ensureFreshSnapshot()
    return this.snapshotWrapped
  }

  private ensureFreshSnapshot(): void {
    if (!this.snapshotDirty || this._killed) return
    this.refreshSnapshot()
  }

  kill(): void {
    if (this._killed) return
    this.markDead(true)
  }

  protected feed(data: string | Uint8Array): void {
    this.feedInternal(data, false)
  }

  protected feedReplay(data: string | Uint8Array): void {
    this.feedInternal(data, true)
  }

  private feedInternal(data: string | Uint8Array, replay: boolean): void {
    if (this._killed) return
    if (replay) this.replaysPending++
    profileTick("feed")
    this.term.write(this.liftGraphics(data), () => {
      if (replay) this.replaysPending--
      if (!this.refreshTracker.supported) this.refreshTracker.markAll()
      this.queueRefresh()
    })
  }

  private liftGraphics(data: string | Uint8Array): string | Uint8Array {
    const write = terminalGraphics()?.writeKitty
    return write ? this.graphicsFilter.push(data, write) : data
  }

  private queueRefresh(): void {
    if (this.listeners.dataCount === 0) {
      this.snapshotDirty = true
      return
    }
    if (this.cancelRefresh) return
    if (this.scheduleRefresh) {
      this.snapshotDirty = true
      this.cancelRefresh = this.scheduleRefresh(() => {
        this.cancelRefresh = null
        this.refreshSnapshot()
      })
      return
    }
    const since = Date.now() - this.lastRefreshAt
    if (since >= SNAPSHOT_COALESCE_MS) {
      this.refreshSnapshot()
      return
    }
    const timer = setTimeout(() => {
      this.cancelRefresh = null
      this.refreshSnapshot()
    }, SNAPSHOT_COALESCE_MS - since)
    this.cancelRefresh = () => clearTimeout(timer)
  }

  private cancelQueuedRefresh(): void {
    this.cancelRefresh?.()
    this.cancelRefresh = null
  }

  private refreshSnapshot(): void {
    if (this._killed) return
    this.cancelQueuedRefresh()
    this.lastRefreshAt = Date.now()
    const result = profileSpan("refresh", () =>
      this.snapshotEngine.refresh(
        this.term,
        this.rows,
        this.scrollbackRows,
        this.refreshTracker,
        this.snapshot,
        this.cursor,
        this.snapshotWindow,
      ),
    )
    if (result === null) {
      this.queueRefresh()
      return
    }
    this.snapshot = result.snapshot
    this.cursor = result.cursor
    this.snapshotWindow = result.snapshotWindow
    this.snapshotWrapped = result.wrapped
    this.snapshotDirty = false
    if (result.changed) this.publishSnapshot()
    if (result.cursorPending) this.queueRefresh()
  }

  private publishSnapshot(): void {
    profileTick("publish")
    this.listeners.publishData(this.snapshot, this.cursor, this.snapshotWindow, this.snapshotWrapped)
  }

  private disposeEmulator(): void {
    try {
      this.term.dispose()
    } catch {}
  }

  protected markDead(killProcess: boolean): void {
    if (this._killed) return
    this._killed = true
    this.cancelQueuedRefresh()
    this.refreshTracker.dispose()
    this.disposeEmulator()
    if (killProcess) {
      try {
        this.transportKill()
      } catch {}
    }
    const exitCbs = this.listeners.drainExits()
    this.listeners.clearData()
    for (const cb of exitCbs) {
      try {
        cb()
      } catch {}
    }
  }

  protected silentDispose(): void {
    this._killed = true
    this.cancelQueuedRefresh()
    this.refreshTracker.dispose()
    this.disposeEmulator()
    this.listeners.clearAll()
  }
}
