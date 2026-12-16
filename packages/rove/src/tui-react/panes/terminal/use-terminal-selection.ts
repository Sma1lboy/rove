import type { BoxRenderable } from "@opentui/core"
import { useRenderer } from "@opentui/react"
import { useEffect, useMemo, useRef, useState } from "react"
import { copyTextToSystemClipboard } from "../../../tui/lib/clipboard-copy"
import type { TerminalRow } from "../../../tui/panes/terminal/pty"
import type { TerminalSnapshotWindow } from "../../../tui/panes/terminal/pty-types"
import {
  type CellPoint,
  EMPTY_SHADOW,
  type SelectionRange,
  type SelectionShadow,
  type SelectionShiftState,
  appTookMouse,
  extractShadowedSelection,
  followContentShift,
  followWindowShift,
  pointerCell,
} from "../../../tui/panes/terminal/terminal-selection"
import type { RowWrapFlags } from "../../../tui/panes/terminal/terminal-wrap"
import { useOptionalNotifications } from "../../context/notifications"
import { useT } from "../../i18n"

const AUTO_SCROLL_MS = 50
const AUTO_SCROLL_MAX_LINES = 5

export interface UseTerminalSelectionOpts {
  bodyEl: BoxRenderable | null
  bodyGeometry: { cols: number; rows: number } | null
  bodyRows: number
  visibleRangeStart: number
  snapshot: readonly TerminalRow[]
  snapshotWindow: TerminalSnapshotWindow | null
  wrapped: RowWrapFlags
  latestFrame?: () => {
    readonly snapshot: readonly TerminalRow[]
    readonly snapshotWindow: TerminalSnapshotWindow | null
    readonly wrapped: RowWrapFlags
    readonly visibleRangeStart: number
  }
  scrollBy: (lines: number, screenX: number, screenY: number) => boolean
  appOwnsMouse: boolean
}

export interface UseTerminalSelectionResult {
  selection: SelectionRange | null
  hasActiveSelection: () => boolean
  cellFromEvent: (evt: { x?: number; y?: number }) => CellPoint | null
  beginSelection: (cell: CellPoint) => void
  dragTo: (evt: { x?: number; y?: number }) => void
  isDragging: () => boolean
  endDragging: () => void
  clearSelection: () => void
  copySelection: () => void
  noteAppScroll: () => void
}

function resolveSelectionPointer(
  opts: UseTerminalSelectionOpts,
  evt: { x?: number; y?: number },
): { cell: CellPoint; edgePull: number } | null {
  const { bodyEl: body, bodyGeometry: geometry, bodyRows } = opts
  const live = opts.latestFrame?.()
  const visibleRangeStart = live ? live.visibleRangeStart : opts.visibleRangeStart
  const snapshot = live ? live.snapshot : opts.snapshot
  if (!body || !geometry) return null
  return pointerCell(
    (evt.x ?? 0) - body.screenX,
    (evt.y ?? 0) - body.screenY,
    { cols: geometry.cols, rows: bodyRows },
    visibleRangeStart,
    snapshot.length,
  )
}

function edgePullFor(at: { cell: CellPoint; edgePull: number }, anchor: CellPoint | null): number {
  if (at.edgePull === 0 || !anchor) return 0
  if (at.edgePull < 0) return at.cell.row < anchor.row ? at.edgePull : 0
  return at.cell.row > anchor.row ? at.edgePull : 0
}

function setRendererCaptured(renderer: ReturnType<typeof useRenderer>, el: BoxRenderable | null): void {
  ;(renderer as unknown as { setCapturedRenderable?: (r: unknown) => void })?.setCapturedRenderable?.(el ?? undefined)
}

function computeNextSelectionShift(
  state: SelectionShiftState,
  prevSnapshot: UseTerminalSelectionOpts["snapshot"],
  prevWindow: UseTerminalSelectionOpts["snapshotWindow"],
  opts: UseTerminalSelectionOpts,
  dragging: boolean,
  appScrolled: boolean,
): SelectionShiftState | "clear" | null {
  const windowed = followWindowShift(state, prevWindow, opts.snapshotWindow, opts.snapshot.length, dragging)
  if (!windowed) return "clear"
  if (windowed !== state) return windowed
  if (!appScrolled || prevSnapshot === opts.snapshot) return null
  return followContentShift(state, prevSnapshot, opts.snapshot, dragging)
}

export function useTerminalSelection(opts: UseTerminalSelectionOpts): UseTerminalSelectionResult {
  const [selAnchor, setSelAnchor] = useState<CellPoint | null>(null)
  const [selHead, setSelHead] = useState<CellPoint | null>(null)
  const draggingRef = useRef(false)
  const anchorRef = useRef<CellPoint | null>(null)
  const dragPointRef = useRef<{ x: number; y: number } | null>(null)
  const appScrolledRef = useRef(false)
  const shadowRef = useRef<SelectionShadow>(EMPTY_SHADOW)
  const lastSnapshotRef = useRef(opts.snapshot)
  const lastWindowRef = useRef(opts.snapshotWindow)
  const autoScrollRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const tickRef = useRef<() => void>(() => {})
  const renderer = useRenderer()
  const notifications = useOptionalNotifications()
  const t = useT()

  const selection = useMemo<SelectionRange | null>(() => {
    if (!selAnchor || !selHead) return null
    if (selAnchor.row === selHead.row && selAnchor.col === selHead.col) return null
    return { anchor: selAnchor, head: selHead }
  }, [selAnchor, selHead])

  const clearSelectionState = (): void => {
    anchorRef.current = null
    appScrolledRef.current = false
    shadowRef.current = EMPTY_SHADOW
    setSelAnchor(null)
    setSelHead(null)
  }

  const stopAutoScroll = (): void => {
    if (!autoScrollRef.current) return
    clearInterval(autoScrollRef.current)
    autoScrollRef.current = null
  }

  const stopDragging = (): void => {
    draggingRef.current = false
    setRendererCaptured(renderer, null)
    dragPointRef.current = null
    stopAutoScroll()
  }

  const beginSelection = (cell: CellPoint): void => {
    const live = opts.latestFrame?.()
    draggingRef.current = true
    setRendererCaptured(renderer, opts.bodyEl)
    appScrolledRef.current = false
    shadowRef.current = EMPTY_SHADOW
    lastSnapshotRef.current = live ? live.snapshot : opts.snapshot
    lastWindowRef.current = live ? live.snapshotWindow : opts.snapshotWindow
    anchorRef.current = cell
    setSelAnchor(cell)
    setSelHead(cell)
  }

  const dragTo = (evt: { x?: number; y?: number }): void => {
    if (!draggingRef.current) return
    const at = resolveSelectionPointer(opts, evt)
    if (!at) return
    dragPointRef.current = { x: evt.x ?? 0, y: evt.y ?? 0 }
    setSelHead(at.cell)
    if (edgePullFor(at, anchorRef.current) === 0) stopAutoScroll()
    else if (!autoScrollRef.current) autoScrollRef.current = setInterval(() => tickRef.current(), AUTO_SCROLL_MS)
  }

  useEffect(() => {
    tickRef.current = () => {
      const point = dragPointRef.current
      const at = point && draggingRef.current ? resolveSelectionPointer(opts, point) : null
      const pull = at ? edgePullFor(at, anchorRef.current) : 0
      if (pull === 0 || !point) {
        stopAutoScroll()
        return
      }
      const capped = Math.max(-AUTO_SCROLL_MAX_LINES, Math.min(AUTO_SCROLL_MAX_LINES, pull))
      if (opts.scrollBy(capped, point.x, point.y)) appScrolledRef.current = true
    }
  })

  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on viewport moves; the pointer is a ref and the resolver is re-made per render.
  useEffect(() => {
    if (!draggingRef.current) return
    const point = dragPointRef.current
    const at = point ? resolveSelectionPointer(opts, point) : null
    if (at) setSelHead(at.cell)
  }, [opts.visibleRangeStart])

  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on snapshot pushes; `selHead` is read from the render that pushed them.
  useEffect(() => {
    const prevSnapshot = lastSnapshotRef.current
    const prevWindow = lastWindowRef.current
    lastSnapshotRef.current = opts.snapshot
    lastWindowRef.current = opts.snapshotWindow
    if (!anchorRef.current) return
    const state: SelectionShiftState = { anchor: anchorRef.current, head: selHead, shadow: shadowRef.current }
    const next = computeNextSelectionShift(
      state,
      prevSnapshot,
      prevWindow,
      opts,
      draggingRef.current,
      appScrolledRef.current,
    )
    if (next === "clear") clearSelectionState()
    else if (next) {
      shadowRef.current = next.shadow
      anchorRef.current = next.anchor
      setSelAnchor(next.anchor)
      setSelHead(next.head)
    }
  }, [opts.snapshot, opts.snapshotWindow])

  const appOwnedMouseRef = useRef(opts.appOwnsMouse)
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the ownership flip alone; the two teardown helpers are re-made every render and listing them would re-run this on every frame.
  useEffect(() => {
    const took = appTookMouse(appOwnedMouseRef.current, opts.appOwnsMouse)
    appOwnedMouseRef.current = opts.appOwnsMouse
    if (!took) return
    stopDragging()
    clearSelectionState()
  }, [opts.appOwnsMouse])

  useEffect(
    () => () => {
      if (autoScrollRef.current) clearInterval(autoScrollRef.current)
    },
    [],
  )

  return {
    selection,
    hasActiveSelection: () => draggingRef.current || anchorRef.current !== null,
    cellFromEvent: (evt) => resolveSelectionPointer(opts, evt)?.cell ?? null,
    beginSelection,
    dragTo,
    isDragging: () => draggingRef.current,
    endDragging: stopDragging,
    clearSelection: clearSelectionState,
    copySelection: () => {
      if (!selection) return
      const live = opts.latestFrame?.()
      const snapshot = live ? live.snapshot : opts.snapshot
      const wrapped = live ? live.wrapped : opts.wrapped
      const text = extractShadowedSelection(snapshot, shadowRef.current, selection, wrapped)
      if (text.trim().length === 0) return
      void copyTextToSystemClipboard(text, (payload) => renderer?.copyToClipboardOSC52(payload)).then((copied) => {
        if (!copied) notifications?.notify({ kind: "error", taskId: "", tabId: "", title: t("tasks.toast.copyFailed") })
      })
    },
    noteAppScroll: () => {
      if (anchorRef.current) appScrolledRef.current = true
    },
  }
}
