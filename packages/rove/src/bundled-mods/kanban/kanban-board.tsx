/** @jsxImportSource @opentui/react */
import { TextAttributes } from "@opentui/core"
import type { TaskGroup } from "@sma1lboy/rove-core/lib/node/task-group.ts"
import type { BoardColumnKey, IssueBoardColumn } from "@sma1lboy/rove-core/state/issues/issue-board.ts"
import type { Issue } from "@sma1lboy/rove-daemon/daemon/stores/issues-store.ts"
import type { ReactNode } from "react"
import type { CursorFollow } from "../../tui-react/lib/use-cursor-follow"
import { host, hostFn } from "./host"
import { KanbanCard } from "./kanban-card"

const useTheme = hostFn((h) => h.theme.useTheme)
const useT = hostFn((h) => h.i18n.useT)

const COLUMN_LABEL_KEY: Record<BoardColumnKey, string> = {
  backlog: "kanban.column.backlog",
  in_progress: "kanban.column.inProgress",
  parked: "kanban.column.parked",
  done: "kanban.column.done",
}

const MIN_CARD_CELLS = 12
const LANE_CHROME = 9
const BOARD_LANES = 4
const MIN_BOARD_CELLS = BOARD_LANES * (MIN_CARD_CELLS + LANE_CHROME) + (BOARD_LANES - 1)

export function needsSingleLane(boardCells: number | null): boolean | null {
  return boardCells === null ? null : boardCells < MIN_BOARD_CELLS
}

export interface KanbanBoardProps {
  readonly columns: readonly IssueBoardColumn[]
  readonly attentionCount: number
  readonly selectedId: number | null
  readonly singleLane: boolean
  readonly taskGroupOf?: (taskId: string) => TaskGroup | undefined
  readonly follow: CursorFollow<number>
  readonly onSelect: (issueId: number) => void
  readonly onOpen: (issue: Issue) => void
  readonly onCardContextMenu?: (issue: Issue, x: number, y: number) => void
}

export function KanbanBoard(props: KanbanBoardProps): ReactNode {
  const { theme, transparentBackground } = useTheme()
  const t = useT()
  const columnBorder = transparentBackground ? theme.border : theme.borderSubtle
  const { columns, selectedId } = props

  const columnAccent = {
    backlog: theme.textMuted,
    in_progress: theme.accent,
    parked: theme.warning,
    done: theme.success,
  } satisfies Record<BoardColumnKey, unknown>

  function card(issue: Issue, column: BoardColumnKey): ReactNode {
    const live = column === "in_progress" || column === "parked"
    const group = live && issue.taskId ? props.taskGroupOf?.(issue.taskId) : undefined
    return (
      <KanbanCard
        key={issue.id}
        issue={issue}
        column={column}
        selected={issue.id === selectedId}
        group={group}
        onSelect={() => props.onSelect(issue.id)}
        onOpen={() => props.onOpen(issue)}
        onContextMenu={props.onCardContextMenu ? (x, y) => props.onCardContextMenu?.(issue, x, y) : undefined}
        boxRef={props.follow.rowRef(issue.id)}
      />
    )
  }

  function lane(col: IssueBoardColumn, opts?: { header?: boolean }): ReactNode {
    return (
      <box
        key={col.key}
        flexGrow={1}
        flexBasis={0}
        {...host().ui.FRAME}
        borderColor={columnBorder}
        paddingLeft={1}
        paddingRight={1}
      >
        {(opts?.header ?? true) ? (
          <box flexDirection="row" justifyContent="space-between" flexShrink={0}>
            <text fg={columnAccent[col.key]} attributes={TextAttributes.BOLD} wrapMode="none">
              {t(COLUMN_LABEL_KEY[col.key])} ({col.issues.length + col.hiddenCount})
            </text>
            {col.key === "in_progress" && props.attentionCount > 0 ? (
              <text fg={theme.warning} attributes={TextAttributes.BOLD} wrapMode="none">
                {t("kanban.attention", { count: String(props.attentionCount) })}
              </text>
            ) : null}
          </box>
        ) : null}
        <scrollbox
          ref={props.follow.scrollRef}
          flexGrow={1}
          flexShrink={1}
          flexBasis={0}
          minHeight={0}
          paddingTop={1}
          paddingRight={1}
          verticalScrollbarOptions={{ showArrows: false, trackOptions: { foregroundColor: "transparent" } }}
          horizontalScrollbarOptions={{ visible: false }}
        >
          {col.issues.map((issue) => card(issue, col.key))}
          {col.issues.length === 0 && col.hiddenCount === 0 ? (
            <text fg={theme.textMuted} wrapMode="none">
              {t("kanban.columnEmpty")}
            </text>
          ) : null}
          {col.hiddenCount > 0 ? (
            <text fg={theme.textMuted} wrapMode="none">
              {t("kanban.more", { count: String(col.hiddenCount) })}
            </text>
          ) : null}
        </scrollbox>
      </box>
    )
  }

  function singleLaneBoard(): ReactNode {
    const active =
      columns.find((col) => col.issues.some((issue) => issue.id === selectedId)) ??
      columns.find((col) => col.issues.length > 0) ??
      columns[0]
    if (!active) return null
    return (
      <box flexDirection="column" flexGrow={1} paddingTop={1}>
        <box flexDirection="row" gap={2} flexShrink={0}>
          {columns.map((col) => (
            <text
              key={col.key}
              fg={col.key === active.key ? columnAccent[col.key] : theme.textMuted}
              attributes={col.key === active.key ? TextAttributes.BOLD : undefined}
              wrapMode="none"
              onMouseUp={() => {
                const first = col.issues[0]
                if (first) props.onSelect(first.id)
              }}
            >
              {t(COLUMN_LABEL_KEY[col.key])} ({col.issues.length + col.hiddenCount})
            </text>
          ))}
        </box>
        {lane(active, { header: false })}
      </box>
    )
  }

  if (props.singleLane) return singleLaneBoard()
  return (
    <box flexDirection="row" gap={1} flexGrow={1} paddingTop={1}>
      {columns.map((col) => lane(col))}
    </box>
  )
}
