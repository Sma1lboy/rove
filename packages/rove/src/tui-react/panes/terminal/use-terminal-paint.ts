import type { BoxRenderable } from "@opentui/core"
import { useRenderer } from "@opentui/react"
import { profileSpan } from "@sma1lboy/rove-core/lib/node/process/render-profile.ts"
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { CursorPos, TerminalRow } from "../../../tui/panes/terminal/pty"
import { type TerminalRenderColors, overlayCursor } from "../../../tui/panes/terminal/terminal-render"
import { type SelectionRange, overlaySelection } from "../../../tui/panes/terminal/terminal-selection"
import { useLatest } from "../../lib/use-latest"
import { TerminalRowPainter } from "./terminal-row-painter"

export interface UseTerminalPaintOpts {
  readonly visibleRows: readonly TerminalRow[]
  readonly firstRow: number
  readonly cols: number
  readonly selection: SelectionRange | null
  readonly cursor: CursorPos | null
  readonly focused: boolean
  readonly colors: TerminalRenderColors
}

export interface UseTerminalPaintResult {
  readonly setGrid: (el: BoxRenderable | null) => void
  readonly paintImperative: (visibleRows: readonly TerminalRow[], cursor: CursorPos | null) => boolean
}

interface PaintInputs {
  readonly painter: TerminalRowPainter
  readonly rows: readonly TerminalRow[]
  readonly cursor: CursorPos | null
  readonly cols: number
  readonly colors: TerminalRenderColors
}

function samePaint(a: PaintInputs | null, b: PaintInputs): boolean {
  if (!a || a.painter !== b.painter || a.cols !== b.cols || a.colors !== b.colors) return false
  if (a.cursor !== b.cursor && (a.cursor?.x !== b.cursor?.x || a.cursor?.y !== b.cursor?.y)) return false
  if (a.rows === b.rows) return true
  if (a.rows.length !== b.rows.length) return false
  for (let i = 0; i < a.rows.length; i++) if (a.rows[i] !== b.rows[i]) return false
  return true
}

export function useTerminalPaint(opts: UseTerminalPaintOpts): UseTerminalPaintResult {
  const { visibleRows, firstRow, cols, selection, cursor, focused, colors } = opts
  const renderer = useRenderer()

  const [grid, setGrid] = useState<BoxRenderable | null>(null)
  const painter = useMemo(() => (grid ? new TerminalRowPainter(grid, renderer) : null), [grid, renderer])
  const painterRef = useLatest(painter)
  const colsRef = useLatest(cols)
  const focusedRef = useLatest(focused)
  const colorsRef = useLatest(colors)
  const lastPaintRef = useRef<PaintInputs | null>(null)

  useLayoutEffect(() => () => painter?.dispose(), [painter])
  useLayoutEffect(() => {
    if (!painter) return
    const inputs = { painter, rows: visibleRows, cursor: focused && !selection ? cursor : null, cols, colors }
    if (!selection && samePaint(lastPaintRef.current, inputs)) return
    lastPaintRef.current = selection ? null : inputs
    const cursorRows = profileSpan("overlay", () => {
      const withSelection = overlaySelection(visibleRows, selection, firstRow, cols)
      return overlayCursor(withSelection, inputs.cursor, colors)
    })
    painter.paint(cursorRows, cols, colors)
  }, [painter, visibleRows, selection, firstRow, cols, cursor, focused, colors])

  const paintImperative = useCallback((rows: readonly TerminalRow[], nextCursor: CursorPos | null): boolean => {
    const currentPainter = painterRef.current
    if (!currentPainter) return false
    const inputs = {
      painter: currentPainter,
      rows,
      cursor: focusedRef.current ? nextCursor : null,
      cols: colsRef.current,
      colors: colorsRef.current,
    }
    if (samePaint(lastPaintRef.current, inputs)) return true
    lastPaintRef.current = inputs
    const cursorRows = profileSpan("overlay", () => overlayCursor(rows, inputs.cursor, inputs.colors))
    currentPainter.paint(cursorRows, inputs.cols, inputs.colors)
    return true
  }, [])

  return { setGrid, paintImperative }
}
