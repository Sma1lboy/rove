/** @jsxImportSource @opentui/react */
import { type BoxRenderable, MouseButton, TextAttributes } from "@opentui/core"
import type { TaskGroup } from "@sma1lboy/rove-core/lib/task-group.ts"
import type { BoardColumnKey } from "@sma1lboy/rove-core/state/issue-board.ts"
import type { Issue } from "@sma1lboy/rove-daemon/daemon/issues-store"
import type { ReactNode } from "react"
import { DueLabel } from "./due-label"
import { host, hostFn } from "./host"

const taskGroupLabel = hostFn((h) => h.tasks.taskGroupLabel)
const taskGroupTone = hostFn((h) => h.tasks.taskGroupTone)
const useTheme = hostFn((h) => h.theme.useTheme)

export function KanbanCard(props: {
  issue: Issue
  column: BoardColumnKey
  selected: boolean
  group: TaskGroup | undefined
  onSelect: () => void
  onOpen: () => void
  onContextMenu?: (x: number, y: number) => void
  boxRef?: (r: BoxRenderable | null) => (() => void) | undefined
}): ReactNode {
  const { theme, transparentBackground } = useTheme()
  const { issue, column, selected } = props
  const columnBorder = transparentBackground ? theme.border : theme.borderSubtle
  const fg = column === "done" ? theme.textMuted : theme.text
  const description = issue.body.trim()
  const badgeLabel = props.group ? taskGroupLabel(props.group) : null
  const badgeTone = props.group ? taskGroupTone(props.group) : null
  const needsAttention = props.group === "waiting-on-you"
  const toneColors = {
    accent: theme.accent,
    warning: theme.warning,
    error: theme.error,
    success: theme.success,
    primary: theme.primary,
    textMuted: theme.textMuted,
  } as const
  return (
    <box
      ref={props.boxRef}
      {...host().ui.FRAME}
      borderColor={selected ? theme.primary : needsAttention ? theme.warning : columnBorder}
      backgroundColor={transparentBackground ? "transparent" : theme.backgroundElement}
      paddingLeft={1}
      paddingRight={1}
      marginBottom={1}
      onMouseUp={(evt: { button: number; x: number; y: number }) => {
        if (evt.button === MouseButton.RIGHT && props.onContextMenu) {
          props.onContextMenu(evt.x, evt.y)
          return
        }
        if (selected) props.onOpen()
        else props.onSelect()
      }}
    >
      <box flexDirection="row" justifyContent="space-between">
        <text fg={fg} attributes={TextAttributes.BOLD} wrapMode="word" flexShrink={1}>
          {issue.title}
        </text>
        <text fg={theme.textMuted} wrapMode="none" flexShrink={0} paddingLeft={1}>
          #{issue.id}
        </text>
      </box>
      <box height={2} overflow="hidden">
        {description ? (
          <text fg={theme.textMuted} wrapMode="word">
            {description}
          </text>
        ) : null}
      </box>
      <box flexDirection="row" justifyContent="space-between">
        {issue.due && column !== "done" ? (
          <DueLabel issue={issue} />
        ) : (
          <text fg={theme.textMuted} wrapMode="none">
            {issue.created}
          </text>
        )}
        {badgeLabel && badgeTone ? (
          <text fg={toneColors[badgeTone]} wrapMode="none">
            {badgeLabel}
          </text>
        ) : null}
      </box>
    </box>
  )
}
