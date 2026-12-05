import type { BoxRenderable } from "@opentui/core"
import { useRenderer } from "@opentui/react"
import { profileSpan } from "@sma1lboy/rove-core/lib/render-profile.ts"
import { useCallback, useLayoutEffect, useMemo, useState } from "react"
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

export function useTerminalPaint(opts: UseTerminalPaintOpts): UseTerminalPaintResult {
  const { visibleRows, firstRow, cols, selection, cursor, focused, colors } = opts
  const renderer = useRenderer()

  const [grid, setGrid] = useState<BoxRenderable | null>(null)
  const painter = useMemo(() => (grid ? new TerminalRowPainter(grid, renderer) : null), [grid, renderer])
  const painterRef = useLatest(painter)
  const colsRef = useLatest(cols)
  const focusedRef = useLatest(focused)
  const colorsRef = useLatest(colors)

  useLayoutEffect(() => () => painter?.dispose(), [painter])
  useLayoutEffect(() => {
    if (!painter) return
    const cursorRows = profileSpan("overlay", () => {
      const withSelection = overlaySelection(visibleRows, selection, firstRow, cols)
      return overlayCursor(withSelection, focused && !selection ? cursor : null, colors)
    })
    painter.paint(cursorRows, cols, colors)
  }, [painter, visibleRows, selection, firstRow, cols, cursor, focused, colors])

  const paintImperative = useCallback((rows: readonly TerminalRow[], nextCursor: CursorPos | null): boolean => {
    const currentPainter = painterRef.current
    if (!currentPainter) return false
    const currentCols = colsRef.current
    const currentColors = colorsRef.current
    const cursorRows = profileSpan("overlay", () =>
      overlayCursor(rows, focusedRef.current ? nextCursor : null, currentColors),
    )
    currentPainter.paint(cursorRows, currentCols, currentColors)
    return true
  }, [])

  return { setGrid, paintImperative }
}
