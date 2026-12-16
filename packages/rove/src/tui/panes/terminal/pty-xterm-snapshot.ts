import type { TerminalStyleRewrite } from "@sma1lboy/rove-core/types/terminal-presentation.ts"
import type { IMarker, Terminal as XtermHeadless } from "@xterm/headless"
import type { CursorPos, TerminalRow, TerminalSnapshotWindow } from "./pty-types"
import { TerminalCursorSettlement } from "./terminal-cursor-settlement"
import { reconcileTerminalCursor, reconcileTerminalRow, reconcileTerminalRows } from "./terminal-snapshot"
import type { RowWrapFlags } from "./terminal-wrap"
import { xtermLineMatchesChunks, xtermLineToChunks } from "./xterm-chunks"
import {
  type SnapshotMeta,
  type XtermRefreshTracker,
  dirtyRowsMatchSnapshot,
  snapshotMeta,
  xtermCursorHidden,
  xtermSynchronizedOutput,
} from "./xterm-refresh"

export type XtermSnapshotRefreshResult = {
  snapshot: readonly TerminalRow[]
  cursor: CursorPos | null
  snapshotWindow: TerminalSnapshotWindow | null
  wrapped: RowWrapFlags
  changed: boolean
  cursorPending: boolean
}

function sameFlags(previous: RowWrapFlags, next: readonly boolean[], startIndex = 0): boolean {
  if (previous.length !== next.length) return false
  for (let i = startIndex; i < next.length; i++) if (previous[i] !== next[i]) return false
  return true
}

const FROZEN_COMPACT_HEAD = 1024

export class XtermSnapshotEngine {
  private frozenRows: TerminalRow[] = []
  private frozenWrapped: boolean[] = []
  private frozenHead = 0
  private frozenStart = 0
  private wrapped: RowWrapFlags = []
  private anchor: IMarker | undefined
  private anchorId = 0
  private snapshotEpoch = 0
  private publishedMeta: SnapshotMeta | null = null
  private lastCursorY = -1
  private lastCursorHidden = false

  private readonly cursorSettlement: TerminalCursorSettlement
  private readonly frozenLookup = {
    get: (absId: number): TerminalRow | undefined => this.getFrozenRow(absId),
  }

  constructor(
    private readonly alternateScreenStyleRewrites?: readonly TerminalStyleRewrite[],
    platform: NodeJS.Platform = process.platform,
  ) {
    this.cursorSettlement = new TerminalCursorSettlement(platform)
  }

  private clearFrozen(): void {
    this.frozenRows = []
    this.frozenWrapped = []
    this.frozenHead = 0
    this.frozenStart = 0
  }

  private get frozenCount(): number {
    return this.frozenRows.length - this.frozenHead
  }

  private getFrozenRow(absId: number): TerminalRow | undefined {
    const offset = absId - this.frozenStart
    if (offset < 0) return undefined
    const idx = this.frozenHead + offset
    return idx < this.frozenRows.length ? this.frozenRows[idx] : undefined
  }

  invalidate(): void {
    this.clearFrozen()
    this.wrapped = []
    this.anchor?.dispose()
    this.anchor = undefined
    this.anchorId = 0
    this.publishedMeta = null
    this.lastCursorY = -1
    this.lastCursorHidden = false
    this.cursorSettlement.reset()
  }

  private syncFrozenScrollback(
    active: XtermHeadless["buffer"]["active"],
    start: number,
    absBase: number,
    canMapAbsolutePrev: boolean,
    prevStartLine: number,
    previousSnapshot: readonly TerminalRow[],
    styleRewrites: readonly TerminalStyleRewrite[] | undefined,
  ): { rowsOut: TerminalRow[]; wrappedOut: boolean[] } {
    const startAbs = absBase + start
    const baseAbs = absBase + active.baseY
    const prevFrozenEnd = this.frozenStart + this.frozenCount
    if (
      this.frozenCount === 0 ||
      startAbs < this.frozenStart ||
      baseAbs < this.frozenStart ||
      startAbs > prevFrozenEnd
    ) {
      this.clearFrozen()
      this.frozenStart = startAbs
    } else {
      if (startAbs > this.frozenStart) {
        this.frozenHead += startAbs - this.frozenStart
        this.frozenStart = startAbs
        if (this.frozenHead >= FROZEN_COMPACT_HEAD && this.frozenHead * 2 >= this.frozenRows.length) {
          this.frozenRows = this.frozenRows.slice(this.frozenHead)
          this.frozenWrapped = this.frozenWrapped.slice(this.frozenHead)
          this.frozenHead = 0
        }
      }
      const newEnd = this.frozenStart + this.frozenCount
      if (baseAbs < newEnd) {
        const keep = this.frozenHead + (baseAbs - this.frozenStart)
        this.frozenRows.length = keep
        this.frozenWrapped.length = keep
      }
    }

    const appendFromAbs = this.frozenStart + this.frozenCount
    for (let absId = appendFromAbs; absId < baseAbs; absId++) {
      const y = absId - absBase
      const line = active.getLine(y)
      const prevIdx = canMapAbsolutePrev ? absId - prevStartLine : -1
      const prevRow = prevIdx >= 0 && prevIdx < previousSnapshot.length ? previousSnapshot[prevIdx] : undefined
      const row: TerminalRow =
        prevRow && xtermLineMatchesChunks(line, prevRow, -1, styleRewrites)
          ? prevRow
          : line
            ? xtermLineToChunks(line, -1, styleRewrites)
            : []
      const stableRow = prevRow ? reconcileTerminalRow(prevRow, row) : row
      this.frozenRows.push(stableRow)
      this.frozenWrapped.push(line?.isWrapped === true)
    }

    const rowsOut = this.frozenHead === 0 ? this.frozenRows.slice() : this.frozenRows.slice(this.frozenHead)
    const wrappedOut = this.frozenHead === 0 ? this.frozenWrapped.slice() : this.frozenWrapped.slice(this.frozenHead)
    if (wrappedOut.length > 0) wrappedOut[0] = false
    return { rowsOut, wrappedOut }
  }

  private appendLiveRows(
    active: XtermHeadless["buffer"]["active"],
    liveStartY: number,
    start: number,
    cursorY: number,
    cursorHidden: boolean,
    sameMeta: boolean,
    dirty: ReturnType<XtermRefreshTracker["peek"]>,
    canMapAbsolutePrev: boolean,
    absBase: number,
    prevStartLine: number,
    previousSnapshot: readonly TerminalRow[],
    styleRewrites: readonly TerminalStyleRewrite[] | undefined,
    rowsOut: TerminalRow[],
    wrappedOut: boolean[],
  ): void {
    const dirtyStartAbs = sameMeta && dirty?.kind === "range" ? active.baseY + dirty.start : -1
    const dirtyEndAbs = sameMeta && dirty?.kind === "range" ? active.baseY + dirty.end : -1
    const cursorRowChanged = this.lastCursorHidden !== cursorHidden

    for (let y = liveStartY; y < active.length; y++) {
      const outIdx = rowsOut.length
      if (
        sameMeta &&
        dirtyStartAbs !== -1 &&
        (y < dirtyStartAbs || y > dirtyEndAbs) &&
        y !== cursorY &&
        y !== this.lastCursorY &&
        !cursorRowChanged &&
        outIdx < previousSnapshot.length &&
        outIdx < this.wrapped.length
      ) {
        rowsOut.push(previousSnapshot[outIdx] as TerminalRow)
        wrappedOut.push(this.wrapped[outIdx] as boolean)
        continue
      }
      const line = active.getLine(y)
      const minLast = !cursorHidden && y === cursorY ? active.cursorX - 1 : -1
      const prevIdx = canMapAbsolutePrev ? absBase + y - prevStartLine : outIdx
      const previousRow = prevIdx >= 0 && prevIdx < previousSnapshot.length ? previousSnapshot[prevIdx] : undefined
      const row: TerminalRow =
        previousRow && xtermLineMatchesChunks(line, previousRow, minLast, styleRewrites)
          ? previousRow
          : line
            ? xtermLineToChunks(line, minLast, styleRewrites)
            : []
      const wraps = y > start && line?.isWrapped === true
      rowsOut.push(row)
      wrappedOut.push(wraps)
    }
  }

  private reconcileRows(
    anchorAlive: boolean,
    windowShifted: boolean,
    frozenPrefixLength: number,
    previousSnapshot: readonly TerminalRow[],
    rowsOut: TerminalRow[],
  ): readonly TerminalRow[] {
    if (windowShifted || rowsOut.length !== previousSnapshot.length) return rowsOut
    if (!anchorAlive) return reconcileTerminalRows(previousSnapshot, rowsOut)
    let rowChanged = false
    for (let i = frozenPrefixLength; i < rowsOut.length; i++) {
      const stable = reconcileTerminalRow(previousSnapshot[i], rowsOut[i] as TerminalRow)
      rowsOut[i] = stable
      if (stable !== previousSnapshot[i]) rowChanged = true
    }
    return rowChanged ? rowsOut : previousSnapshot
  }

  private ensureAnchor(
    term: XtermHeadless,
    active: XtermHeadless["buffer"]["active"],
  ): { canAnchor: boolean; anchorAlive: boolean; absBase: number } {
    const canAnchor = active.type !== "alternate" && active.baseY > 0
    if (canAnchor && (this.anchor === undefined || this.anchor.isDisposed)) {
      this.clearFrozen()
      const fresh = term.registerMarker(-active.cursorY - 1)
      if (fresh) {
        this.snapshotEpoch += 1
        this.anchor = fresh
        this.anchorId = fresh.line
      }
    }
    const anchorAlive = canAnchor && this.anchor !== undefined && !this.anchor.isDisposed
    const absBase = anchorAlive ? this.anchorId - (this.anchor as IMarker).line : 0
    return { canAnchor, anchorAlive, absBase }
  }

  private maybeReanchor(
    term: XtermHeadless,
    active: XtermHeadless["buffer"]["active"],
    canAnchor: boolean,
    anchorAlive: boolean,
    absBase: number,
  ): void {
    if (!canAnchor || (anchorAlive && (this.anchor as IMarker).line >= Math.max(16, active.baseY >> 1))) return
    const next = term.registerMarker(-active.cursorY - 1)
    if (!next) return
    this.anchorId = anchorAlive ? absBase + next.line : 0
    this.anchor?.dispose()
    this.anchor = next
  }

  private finalizeRefresh(
    snapshot: readonly TerminalRow[],
    previousSnapshot: readonly TerminalRow[],
    nextCursor: CursorPos | null,
    previousCursor: CursorPos | null,
    snapshotWindow: TerminalSnapshotWindow | null,
    previousWindow: TerminalSnapshotWindow | null,
    wrappedOut: boolean[],
    anchorAlive: boolean,
    windowShifted: boolean,
    frozenPrefixLength: number,
    atFrameEnd: boolean,
    currentMeta: ReturnType<typeof snapshotMeta>,
    cursorY: number,
    cursorHidden: boolean,
    refreshTracker: XtermRefreshTracker,
  ): XtermSnapshotRefreshResult {
    const cursor = this.cursorSettlement.update(nextCursor, snapshot, atFrameEnd, Date.now())
    refreshTracker.clear()
    this.publishedMeta = currentMeta
    this.lastCursorY = cursorY
    this.lastCursorHidden = cursorHidden
    const wrapCompareFrom =
      anchorAlive && !windowShifted && wrappedOut.length === this.wrapped.length ? frozenPrefixLength : 0
    const wrapLayoutMoved = !sameFlags(this.wrapped, wrappedOut, wrapCompareFrom)
    if (wrapLayoutMoved) this.wrapped = wrappedOut
    const changed =
      snapshot !== previousSnapshot || cursor !== previousCursor || snapshotWindow !== previousWindow || wrapLayoutMoved
    return {
      snapshot,
      cursor,
      snapshotWindow,
      wrapped: this.wrapped,
      changed,
      cursorPending: this.cursorSettlement.pending,
    }
  }

  refresh(
    term: XtermHeadless,
    rows: number,
    scrollbackRows: number,
    refreshTracker: XtermRefreshTracker,
    previousSnapshot: readonly TerminalRow[],
    previousCursor: CursorPos | null,
    previousWindow: TerminalSnapshotWindow | null,
  ): XtermSnapshotRefreshResult | null {
    if (xtermSynchronizedOutput(term)) return null
    const active = term.buffer.active
    const styleRewrites = active.type === "alternate" ? this.alternateScreenStyleRewrites : undefined
    const cursorHidden = xtermCursorHidden(term)
    const currentMeta = snapshotMeta(active, rows, scrollbackRows)
    const nextCursor = reconcileTerminalCursor(
      previousCursor,
      cursorHidden ? null : { x: active.cursorX, y: active.baseY + active.cursorY - currentMeta.start },
    )
    const frameCursor = refreshTracker.synchronizedCursor
    const atFrameEnd =
      nextCursor !== null && frameCursor?.x === nextCursor.x && frameCursor.y === nextCursor.y + currentMeta.start
    const verifyAnchor = this.anchor
    const verifyFrozen =
      active.type !== "alternate" && verifyAnchor !== undefined && !verifyAnchor.isDisposed
        ? { baseY: active.baseY, absBase: this.anchorId - verifyAnchor.line, cache: this.frozenLookup }
        : null
    const dirty = refreshTracker.peek()
    if (
      dirtyRowsMatchSnapshot(
        active,
        previousSnapshot,
        this.publishedMeta,
        currentMeta,
        dirty,
        cursorHidden,
        verifyFrozen,
        styleRewrites,
      )
    ) {
      refreshTracker.clear()
      this.publishedMeta = currentMeta
      this.lastCursorY = active.baseY + active.cursorY
      this.lastCursorHidden = cursorHidden
      const cursor = this.cursorSettlement.update(nextCursor, previousSnapshot, atFrameEnd, Date.now())
      return {
        snapshot: previousSnapshot,
        cursor,
        snapshotWindow: previousWindow,
        wrapped: this.wrapped,
        changed: cursor !== previousCursor,
        cursorPending: this.cursorSettlement.pending,
      }
    }

    const { canAnchor, anchorAlive, absBase } = this.ensureAnchor(term, active)
    const cursorY = active.baseY + active.cursorY
    const start = currentMeta.start
    const prevMeta = this.publishedMeta
    const sameMeta =
      prevMeta !== null &&
      prevMeta.type === currentMeta.type &&
      prevMeta.baseY === currentMeta.baseY &&
      prevMeta.length === currentMeta.length &&
      prevMeta.start === currentMeta.start
    const canMapAbsolutePrev = anchorAlive && previousWindow !== null && previousWindow.epoch === this.snapshotEpoch
    const prevStartLine = canMapAbsolutePrev ? previousWindow.startLine : 0

    const { rowsOut, wrappedOut } = anchorAlive
      ? this.syncFrozenScrollback(
          active,
          start,
          absBase,
          canMapAbsolutePrev,
          prevStartLine,
          previousSnapshot,
          styleRewrites,
        )
      : { rowsOut: [] as TerminalRow[], wrappedOut: [] as boolean[] }
    const frozenPrefixLength = anchorAlive ? rowsOut.length : 0
    this.appendLiveRows(
      active,
      anchorAlive ? active.baseY : start,
      start,
      cursorY,
      cursorHidden,
      sameMeta,
      dirty,
      canMapAbsolutePrev,
      absBase,
      prevStartLine,
      previousSnapshot,
      styleRewrites,
      rowsOut,
      wrappedOut,
    )
    this.maybeReanchor(term, active, canAnchor, anchorAlive, absBase)

    const nextStartLine = absBase + start
    const snapshotWindow = anchorAlive
      ? previousWindow?.epoch === this.snapshotEpoch && previousWindow.startLine === nextStartLine
        ? previousWindow
        : { epoch: this.snapshotEpoch, startLine: nextStartLine }
      : null
    const windowShifted = anchorAlive && snapshotWindow !== previousWindow
    const snapshot = this.reconcileRows(anchorAlive, windowShifted, frozenPrefixLength, previousSnapshot, rowsOut)
    return this.finalizeRefresh(
      snapshot,
      previousSnapshot,
      nextCursor,
      previousCursor,
      snapshotWindow,
      previousWindow,
      wrappedOut,
      anchorAlive,
      windowShifted,
      frozenPrefixLength,
      atFrameEnd,
      currentMeta,
      cursorY,
      cursorHidden,
      refreshTracker,
    )
  }
}
