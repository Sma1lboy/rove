import type { Issue } from "@sma1lboy/rove-daemon/daemon/issues-store"
import { statusDisposition } from "@sma1lboy/rove-daemon/daemon/status-disposition"
import { localDay } from "../lib/pure/local-day.ts"

export type BoardColumnKey = "backlog" | "in_progress" | "parked" | "done"

const BOARD_COLUMN_ORDER: readonly BoardColumnKey[] = ["backlog", "in_progress", "parked", "done"]

export const COLUMN_CAP = 20

export interface IssueBoardColumn {
  key: BoardColumnKey
  issues: Issue[]
  hiddenCount: number
}

export type BoardDirection = "up" | "down" | "left" | "right"

export function moveBoardSelection(
  columns: readonly IssueBoardColumn[],
  currentId: number | null,
  dir: BoardDirection,
): number | null {
  const firstVisible = columns.find((column) => column.issues.length > 0)?.issues[0]?.id ?? null
  if (currentId == null) return firstVisible
  let col = -1
  let row = -1
  for (const [c, column] of columns.entries()) {
    const r = column.issues.findIndex((issue) => issue.id === currentId)
    if (r !== -1) {
      col = c
      row = r
      break
    }
  }
  if (col === -1) return firstVisible
  if (dir === "up" || dir === "down") {
    const column = columns[col]?.issues ?? []
    const next = dir === "up" ? row - 1 : row + 1
    return column[Math.max(0, Math.min(next, column.length - 1))]?.id ?? currentId
  }
  const step = dir === "left" ? -1 : 1
  for (let c = col + step; c >= 0 && c < columns.length; c += step) {
    const column = columns[c]?.issues ?? []
    if (column.length === 0) continue
    return column[Math.min(row, column.length - 1)]?.id ?? currentId
  }
  return currentId
}

export function issueColumnKey(issue: Issue, taskExists?: (taskId: string) => boolean): BoardColumnKey {
  const disposition = statusDisposition(issue.status)
  if (disposition === "terminal") return "done"
  if (disposition === "parked") return "parked"
  if (issue.taskId !== undefined && issue.taskId !== "" && (taskExists?.(issue.taskId) ?? true)) return "in_progress"
  if (issue.status === "doing") return "in_progress"
  return "backlog"
}

export function applyBoardAttention(
  columns: readonly IssueBoardColumn[],
  needsYou: (taskId: string) => boolean,
): { columns: readonly IssueBoardColumn[]; attentionCount: number } {
  let attentionCount = 0
  const next = columns.map((col) => {
    if (col.key !== "in_progress") return col
    const attention: Issue[] = []
    const rest: Issue[] = []
    for (const issue of col.issues) {
      const linked = issue.taskId !== undefined && issue.taskId !== ""
      if (linked && needsYou(issue.taskId as string)) attention.push(issue)
      else rest.push(issue)
    }
    attentionCount = attention.length
    return attention.length === 0 ? col : { ...col, issues: [...attention, ...rest] }
  })
  return { columns: next, attentionCount }
}

export function compareIssues(a: Issue, b: Issue): number {
  if (a.created !== b.created) return a.created < b.created ? 1 : -1
  return b.id - a.id
}

export function buildIssueBoard(
  issues: readonly Issue[],
  taskExists?: (taskId: string) => boolean,
): IssueBoardColumn[] {
  const buckets: Record<BoardColumnKey, Issue[]> = { backlog: [], in_progress: [], parked: [], done: [] }
  for (const issue of issues) buckets[issueColumnKey(issue, taskExists)].push(issue)
  return BOARD_COLUMN_ORDER.map((key) => {
    const capped = key === "done" || key === "parked"
    const sorted = buckets[key].sort(compareIssues)
    if (!capped || sorted.length <= COLUMN_CAP) return { key, issues: sorted, hiddenCount: 0 }
    return { key, issues: sorted.slice(0, COLUMN_CAP), hiddenCount: sorted.length - COLUMN_CAP }
  })
}

export type IssueDueState = "overdue" | "today" | "upcoming"

/** A finished issue, or one with no due date, has no due state. */
export function issueDueState(
  issue: Pick<Issue, "due" | "status">,
  today: string = localDay(Date.now()),
): IssueDueState | null {
  if (!issue.due || statusDisposition(issue.status) === "terminal") return null
  if (issue.due < today) return "overdue"
  return issue.due === today ? "today" : "upcoming"
}
