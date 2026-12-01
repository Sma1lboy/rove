/** @jsxImportSource @opentui/react */

import { type BoxRenderable, MouseButton } from "@opentui/core"
import type { RowTokenMap, TaskEngineState, TaskJobState } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { WorktreeChanges } from "@sma1lboy/rove-client/worktree/worktree-changes.ts"
import { charWidth } from "@sma1lboy/rove-core/lib/display-width.ts"
import type { TreeGuide } from "@sma1lboy/rove-core/lib/tree-guides.ts"
import type { ReactNode } from "react"
import { SIDEBAR_WIDTH } from "../../../tui/panes/sidebar/view-core"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { resolveRowSelectionChrome } from "../../ui/row-selection-chrome"
import { useHoverFill } from "../../ui/use-hover-fill"

const GUIDE_CELLS: Readonly<Record<TreeGuide, string>> = { pipe: "│ ", blank: "  ", tee: "│ ", elbow: "╰ " }

export type TreeRowShared = {
  readonly width?: number
  readonly cursorIndex: number
  readonly activeRowId: string | null
  readonly selectedTaskId: string | null
  readonly movingRowId?: string | null
  readonly rowEls: Map<number, BoxRenderable>
  readonly onPress: (flatIndex: number, rowId: string) => void
  readonly onContextMenu?: (flatIndex: number, rowId: string, x: number, y: number) => void
  readonly onToggleFold?: (taskId: string) => void
  readonly branchTick: number
  readonly engineTabState?: ReadonlyMap<string, ReadonlyMap<string, TaskEngineState>>
  readonly engineLifecycle?: ReadonlyMap<string, { readonly subagents: number }>
  readonly taskJobs?: ReadonlyMap<string, TaskJobState>
  readonly rowTokens?: RowTokenMap
  readonly worktreeChanges?: ReadonlyMap<string, WorktreeChanges | null> | null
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

export function MoveChip(props: { readonly rowId: string; readonly shared: TreeRowShared }) {
  const { theme } = useTheme()
  const t = useT()
  if (props.shared.movingRowId !== props.rowId) return null
  return (
    <text fg={theme.info} wrapMode="none" flexShrink={0}>
      {t("tasks.moveChip").trim()}
    </text>
  )
}

export function RowShell(props: {
  readonly rowId: string
  readonly flatIndex: number
  readonly guides?: readonly TreeGuide[]
  readonly shared: TreeRowShared
  readonly children: ReactNode
}) {
  const { theme } = useTheme()
  const shared = props.shared
  const selection = resolveRowSelectionChrome(theme, {
    cursor: shared.cursorIndex === props.flatIndex,
    selected: shared.activeRowId === props.rowId,
  })
  const hover = useHoverFill()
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
      backgroundColor={selection.backgroundColor ?? hover.fill}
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
      <text fg={selection.markerColor ?? theme.border} wrapMode="none">
        {selection.marker === " " && hover.hovered ? "▏" : selection.marker}
      </text>
      {props.guides?.length ? (
        <text fg={theme.border} wrapMode="none" flexShrink={0}>
          {props.guides.map((guide) => GUIDE_CELLS[guide]).join("")}
        </text>
      ) : null}
      {props.children}
    </box>
  )
}
