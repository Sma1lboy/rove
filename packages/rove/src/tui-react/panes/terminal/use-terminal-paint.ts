import type { BoxRenderable } from "@opentui/core"
import { useRenderer } from "@opentui/react"
import { profileSpan } from "@sma1lboy/rove-core/lib/render-profile.ts"
import { useLayoutEffect, useMemo, useState } from "react"
import type { TerminalRow } from "../../../tui/panes/terminal/pty"
import { type TerminalRenderColors, overlayCursor } from "../../../tui/panes/terminal/terminal-render"
import { type SelectionRange, overlaySelection } from "../../../tui/panes/terminal/terminal-selection"
import { TerminalRowPainter } from "./terminal-row-painter"

export interface UseTerminalPaintOpts {
  readonly visibleRows: readonly TerminalRow[]
  readonly firstRow: number
  readonly cols: number
  readonly selection: SelectionRange | null
  readonly cursor: { x: number; y: number } | null
  readonly focused: boolean
  readonly colors: TerminalRenderColors
}

export function useTerminalPaint(opts: UseTerminalPaintOpts): (el: BoxRenderable | null) => void {
  const { visibleRows, firstRow, cols, selection, cursor, focused, colors } = opts
  const renderer = useRenderer()

  const cursorRows = useMemo(
    () =>
      profileSpan("overlay", () => {
        const withSelection = overlaySelection(visibleRows, selection, firstRow, cols)
        return overlayCursor(withSelection, focused && !selection ? cursor : null, colors)
      }),
    [visibleRows, selection, firstRow, cols, cursor, focused, colors],
  )

  const [grid, setGrid] = useState<BoxRenderable | null>(null)
  const painter = useMemo(() => (grid ? new TerminalRowPainter(grid, renderer) : null), [grid, renderer])
  useLayoutEffect(() => () => painter?.dispose(), [painter])
  useLayoutEffect(() => {
    painter?.paint(cursorRows, cols, colors)
  }, [painter, cursorRows, cols, colors])
  return setGrid
}
