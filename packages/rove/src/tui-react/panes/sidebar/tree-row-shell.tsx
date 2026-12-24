/** @jsxImportSource @opentui/react */

import { type BoxRenderable, MouseButton } from "@opentui/core"
import { charWidth } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import type { TreeGuide } from "@sma1lboy/rove-core/lib/pure/display/tree-guides.ts"
import { type ReactNode, memo } from "react"
import { mixInk } from "../../../tui/lib/breathe"
import { SIDEBAR_WIDTH } from "../../../tui/panes/sidebar/view-core"
import { SurfaceThemeProvider, useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { useHoverFill } from "../../ui/use-hover-fill"

const GUIDE_CELLS: Readonly<Record<TreeGuide, string>> = { pipe: "│ ", blank: "  ", tee: "│ ", elbow: "╰ " }
const BELOW_CELLS: Readonly<Record<TreeGuide, string>> = { pipe: "│ ", blank: "  ", tee: "│ ", elbow: "  " }
const ABOVE_CELLS: Readonly<Record<TreeGuide, string>> = { pipe: "│ ", blank: "  ", tee: "│ ", elbow: "│ " }

export type TreeRowShared = {
  readonly width?: number
  readonly rowEls: Map<number, BoxRenderable>
  readonly onPress: (flatIndex: number, rowId: string) => void
  readonly onContextMenu?: (flatIndex: number, rowId: string, x: number, y: number) => void
  readonly onToggleFold?: (taskId: string) => void
  readonly branchTick: number
  readonly twoLine?: boolean
}

export function treeLabelBudget(shared: TreeRowShared, reserved: number): number {
  const width = shared.width ?? SIDEBAR_WIDTH
  return Math.max(6, width - 2 - reserved)
}

export function clusterCells(text: string): number {
  let cells = 1
  for (const ch of text) cells += charWidth(ch.codePointAt(0) ?? 0)
  return cells
}

export type RowMarks = { readonly cursor: boolean; readonly selected: boolean; readonly moving: boolean }

const MARKS: readonly RowMarks[] = Array.from({ length: 8 }, (_, i) => ({
  cursor: (i & 1) !== 0,
  selected: (i & 2) !== 0,
  moving: (i & 4) !== 0,
}))

export function rowMarks(cursor: boolean, selected: boolean, moving: boolean): RowMarks {
  return MARKS[(cursor ? 1 : 0) | (selected ? 2 : 0) | (moving ? 4 : 0)] as RowMarks
}

export const NO_MARKS = rowMarks(false, false, false)

export function MoveChip(props: { readonly moving: boolean }) {
  const { theme } = useTheme()
  const t = useT()
  if (!props.moving) return null
  return (
    <text fg={theme.info} wrapMode="none" flexShrink={0}>
      {t("tasks.moveChip").trim()}
    </text>
  )
}

export const RowGap = memo(function RowGap(props: { readonly guides?: readonly TreeGuide[] }) {
  const { theme } = useTheme()
  return (
    <box height={1} flexShrink={0} paddingLeft={1}>
      {props.guides?.length ? (
        <text fg={theme.border} wrapMode="none">
          {props.guides.map((guide) => ABOVE_CELLS[guide]).join("")}
        </text>
      ) : null}
    </box>
  )
})

export function RowShell(props: {
  readonly rowId: string
  readonly flatIndex: number
  readonly guides?: readonly TreeGuide[]
  readonly shared: TreeRowShared
  readonly marks: RowMarks
  readonly twoLine?: boolean
  readonly children: ReactNode
}) {
  const { theme } = useTheme()
  const shared = props.shared
  const hover = useHoverFill()
  const strong = theme.backgroundElement
  const fill =
    props.marks.cursor || hover.hovered
      ? strong
      : props.marks.selected
        ? theme.backgroundPanel.a === 0
          ? strong
          : mixInk(strong, theme.backgroundPanel, 0.5)
        : undefined
  return (
    <box
      ref={(renderable: BoxRenderable | null) => {
        if (!renderable) return
        shared.rowEls.set(props.flatIndex, renderable)
        return () => {
          if (shared.rowEls.get(props.flatIndex) === renderable) shared.rowEls.delete(props.flatIndex)
        }
      }}
      width="100%"
      flexDirection="row"
      gap={0}
      backgroundColor={fill}
      {...hover.handlers}
      onMouseUp={(evt: { button: number; x: number; y: number; stopPropagation(): void }) => {
        evt.stopPropagation()
        if (evt.button === MouseButton.RIGHT && shared.onContextMenu) {
          shared.onContextMenu(props.flatIndex, props.rowId, evt.x, evt.y)
          return
        }
        shared.onPress(props.flatIndex, props.rowId)
      }}
    >
      <text wrapMode="none">{props.twoLine ? " \n " : " "}</text>
      {props.guides?.length ? (
        <text fg={theme.border} wrapMode="none" flexShrink={0}>
          {props.guides.map((guide) => GUIDE_CELLS[guide]).join("") +
            (props.twoLine ? `\n${props.guides.map((guide) => BELOW_CELLS[guide]).join("")}` : "")}
        </text>
      ) : null}
      <SurfaceThemeProvider active={fill !== undefined}>{props.children}</SurfaceThemeProvider>
    </box>
  )
}
