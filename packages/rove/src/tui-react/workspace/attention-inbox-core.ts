import type { AttentionInboxItem } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { compareRecent } from "@sma1lboy/rove-client/sidebar/groups.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { attentionInboxItemKey, isRoutineInboxState } from "@sma1lboy/rove-daemon/daemon/protocol"
import { type InboxVisit, inboxVisitIndex } from "./inbox-visits"

export const attentionInboxKey = attentionInboxItemKey

export function attentionInboxCounts(items: readonly AttentionInboxItem[]): { total: number } {
  return { total: items.length }
}

export function visitResolvedEpisodes(
  items: readonly AttentionInboxItem[],
  visit: { taskId: string; tabId: string | null },
): AttentionInboxItem[] {
  return items.filter(
    (item) =>
      item.state !== "decision_needed" &&
      item.state !== "report_missing" &&
      item.taskId === visit.taskId &&
      (item.tabId === null || item.tabId === visit.tabId),
  )
}

export function isAttentionInboxItemAvailable(
  item: AttentionInboxItem,
  task: Pick<Task, "deletion"> | undefined,
  hasTab: (tabId: string) => boolean | undefined,
): boolean {
  if (isRoutineInboxState(item.state)) return true
  if (item.state === "decision_needed") return true
  if (item.state === "report_missing") return item.taskId !== null && task !== undefined && !task.deletion
  if (item.taskId === null || task === undefined || task.deletion) return false
  if (item.tabId === null) return true
  return hasTab(item.tabId) !== false
}

export function partitionAttentionInboxAvailability(
  items: readonly AttentionInboxItem[],
  tasks: readonly Pick<Task, "id" | "deletion">[],
  hasTab: (taskId: string, tabId: string) => boolean | undefined,
): { availableItems: AttentionInboxItem[]; unavailableItems: AttentionInboxItem[] } {
  const tasksById = new Map<string, Pick<Task, "id" | "deletion">>(tasks.map((task) => [task.id, task]))
  const availableItems: AttentionInboxItem[] = []
  const unavailableItems: AttentionInboxItem[] = []
  for (const item of items) {
    const taskId = item.taskId
    const available = isAttentionInboxItemAvailable(
      item,
      taskId === null ? undefined : tasksById.get(taskId),
      (tabId) => (taskId === null ? undefined : hasTab(taskId, tabId)),
    )
    if (available) availableItems.push(item)
    else unavailableItems.push(item)
  }
  return { availableItems, unavailableItems }
}

function inboxBand(item: AttentionInboxItem): 0 | 1 {
  return item.state === "turn_complete" ? 1 : 0
}

export function sortAttentionInbox(
  items: readonly AttentionInboxItem[],
  taskOrder: readonly string[],
): AttentionInboxItem[] {
  const taskIndex = new Map(taskOrder.map((id, index) => [id, index]))
  return [...items].sort((a, b) => {
    const band = inboxBand(a) - inboxBand(b)
    if (band !== 0) return band
    const age = a.at - b.at
    if (age !== 0) return age
    const task =
      (taskIndex.get(a.taskId ?? "") ?? Number.MAX_SAFE_INTEGER) -
      (taskIndex.get(b.taskId ?? "") ?? Number.MAX_SAFE_INTEGER)
    if (task !== 0) return task
    return attentionInboxItemKey(a).localeCompare(attentionInboxItemKey(b))
  })
}

const INBOX_RECENT_LIMIT = 5

export type InboxRow =
  | { readonly kind: "header"; readonly id: string; readonly section: "attention" | "recent" }
  | { readonly kind: "attention"; readonly id: string; readonly item: AttentionInboxItem }
  | {
      readonly kind: "recent"
      readonly id: string
      readonly task: Task
      readonly tabId: string | null
      readonly at: number
    }

export function inboxRows(
  items: readonly AttentionInboxItem[],
  tasks: readonly Task[],
  options: {
    selectedId?: string | null
    selectedTabId?: string | null
    recentLimit?: number
    visits?: readonly InboxVisit[]
    tabExists?: (taskId: string, tabId: string) => boolean | undefined
  } = {},
): InboxRow[] {
  const attention = sortAttentionInbox(
    items,
    tasks.map((task) => task.id),
  )
  const tasksById = new Map(tasks.map((task) => [String(task.id), task]))
  const pendingTasks = new Set(items.map((item) => item.taskId))
  const coveredTab = (taskId: string, tabId: string | null): boolean =>
    items.some((item) => item.taskId === taskId && (item.tabId === null || item.tabId === tabId))
  const visited = [...inboxVisitIndex(options.visits ?? []).values()]
  const isSelected = (taskId: string, tabId: string | null): boolean =>
    taskId === options.selectedId && (options.selectedTabId == null || tabId === options.selectedTabId)
  const tabAlive = (visit: InboxVisit): boolean =>
    visit.tabId === null || options.tabExists?.(visit.taskId, visit.tabId) !== false
  const visitedRows = visited
    .map((visit) => ({ visit, task: tasksById.get(visit.taskId) }))
    .filter(
      (entry): entry is { visit: InboxVisit; task: Task } =>
        entry.task !== undefined &&
        !entry.task.deletion &&
        tabAlive(entry.visit) &&
        !coveredTab(entry.visit.taskId, entry.visit.tabId) &&
        !isSelected(entry.visit.taskId, entry.visit.tabId),
    )
    .map(({ visit, task }) => ({
      kind: "recent" as const,
      id: visit.tabId ? `r:${visit.taskId}:${visit.tabId}` : `r:${visit.taskId}`,
      task,
      tabId: visit.tabId,
      at: visit.at,
    }))
  const seenTasks = new Set(visitedRows.map((row) => row.task.id))
  const unvisitedRows = tasks
    .filter(
      (task) =>
        !task.deletion && !seenTasks.has(task.id) && !pendingTasks.has(task.id) && task.id !== options.selectedId,
    )
    .sort(compareRecent)
    .map((task) => ({ kind: "recent" as const, id: `r:${task.id}`, task, tabId: null, at: taskMtime(task) }))
  const recent = [...visitedRows, ...unvisitedRows].slice(0, options.recentLimit ?? INBOX_RECENT_LIMIT)
  const rows: InboxRow[] = []
  if (attention.length > 0) {
    rows.push({ kind: "header", id: "header:attention", section: "attention" })
    for (const item of attention) rows.push({ kind: "attention", id: `a:${attentionInboxItemKey(item)}`, item })
  }
  if (recent.length > 0) {
    rows.push({ kind: "header", id: "header:recent", section: "recent" })
    rows.push(...recent)
  }
  return rows
}

function taskMtime(task: Task): number {
  const parsed = Date.parse(task.updatedAt || task.createdAt)
  return Number.isFinite(parsed) ? parsed : 0
}

export function nextSelectableRow(rows: readonly InboxRow[], from: number, delta: 1 | -1): number {
  const total = rows.length
  let index = from
  for (let step = 0; step < total; step++) {
    index = (index + delta + total) % total
    if (rows[index]?.kind !== "header") return index
  }
  return from
}

export function clampSelectableRow(rows: readonly InboxRow[], cursor: number): number {
  if (rows.length === 0) return 0
  const bounded = Math.min(Math.max(cursor, 0), rows.length - 1)
  return rows[bounded]?.kind === "header" ? nextSelectableRow(rows, bounded, 1) : bounded
}

export type InboxWindow = {
  readonly visible: InboxRow[]
  readonly hiddenAbove: number
  readonly hiddenBelow: number
}

export function windowInboxRows(rows: readonly InboxRow[], cursor: number, budget: number): InboxWindow {
  const cardIndexes = rows.reduce<number[]>((acc, row, index) => {
    if (row.kind !== "header") acc.push(index)
    return acc
  }, [])
  if (cardIndexes.length <= budget) return { visible: [...rows], hiddenAbove: 0, hiddenBelow: 0 }
  const cursorCard = Math.max(0, cardIndexes.indexOf(clampSelectableRow(rows, cursor)))
  const firstCard = Math.max(0, Math.min(cursorCard - budget + 1, cardIndexes.length - budget))
  const lastCard = firstCard + budget - 1
  const start = firstCard === 0 ? 0 : (cardIndexes[firstCard] ?? 0)
  const startWithHeader = start > 0 && rows[start - 1]?.kind === "header" ? start - 1 : start
  const end = (cardIndexes[lastCard] ?? rows.length - 1) + 1
  return {
    visible: rows.slice(startWithHeader, end),
    hiddenAbove: firstCard,
    hiddenBelow: cardIndexes.length - lastCard - 1,
  }
}

export function nextAttentionInboxTarget(
  items: readonly AttentionInboxItem[],
  taskOrder: readonly string[],
  current: { taskId: string | null; tabId: string | null },
  isAvailable: (item: AttentionInboxItem) => boolean = () => true,
): AttentionInboxItem | null {
  const liveTasks = new Set(taskOrder)
  const ordered = sortAttentionInbox(items, taskOrder).filter(
    (item) =>
      (isRoutineInboxState(item.state) || item.taskId === null || liveTasks.has(item.taskId)) && isAvailable(item),
  )
  if (ordered.length === 0) return null
  const currentKey = current.taskId === null ? null : attentionInboxItemKey(current)
  const currentIndex =
    currentKey === null ? -1 : ordered.findIndex((item) => attentionInboxItemKey(item) === currentKey)
  if (currentIndex < 0) return ordered[0] ?? null
  if (ordered.length === 1) return ordered[0] ?? null
  return ordered[(currentIndex + 1) % ordered.length] ?? null
}
