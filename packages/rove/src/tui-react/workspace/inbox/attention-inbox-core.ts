import type { AttentionInboxItem } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import {
  INBOX_FINISHED,
  INBOX_PENDING,
  type InboxSection,
  inboxCount,
  inboxSection,
  orderInbox,
} from "@sma1lboy/rove-client/lib/inbox.ts"
import { compareRecent, taskTime } from "@sma1lboy/rove-client/sidebar/groups.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { attentionInboxItemKey, isRoutineInboxState } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { type InboxVisit, inboxVisitIndex } from "./inbox-visits"

export const attentionInboxKey = attentionInboxItemKey

export interface InboxCounts {
  readonly pending: number
  readonly finished: number
}

export function attentionInboxCounts(items: readonly AttentionInboxItem[]): InboxCounts {
  const count = (sections: readonly InboxSection[]) => inboxCount(items, sections, (item) => item.detail?.gate?.group)
  return { pending: count(INBOX_PENDING), finished: count(INBOX_FINISHED) }
}

export const inboxCountText = ({ pending, finished }: InboxCounts): string =>
  pending > 0 || finished === 0 ? String(pending) : "•"

export function visitResolvedEpisodes(
  items: readonly AttentionInboxItem[],
  visit: { taskId: string; tabId: string | null },
): AttentionInboxItem[] {
  return items.filter(
    (item) =>
      item.unread &&
      !isRoutineInboxState(item.state) &&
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

export function sortAttentionInbox(
  items: readonly AttentionInboxItem[],
  taskOrder: readonly string[],
): AttentionInboxItem[] {
  return orderInbox(items, taskOrder, attentionInboxItemKey)
}

const INBOX_RECENT_LIMIT = 5

export type InboxRow =
  | { readonly kind: "header"; readonly id: string; readonly section: InboxSection | "recent" }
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
    items.some((item) => item.taskId === taskId && (tabId === null || item.tabId === null || item.tabId === tabId))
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
    .map((task) => ({ kind: "recent" as const, id: `r:${task.id}`, task, tabId: null, at: taskTime(task) }))
  const recent = [...visitedRows, ...unvisitedRows].slice(0, options.recentLimit ?? INBOX_RECENT_LIMIT)
  const rows: InboxRow[] = []
  let previous: InboxSection | undefined
  for (const item of attention) {
    const section = inboxSection(item)
    if (section !== previous) rows.push({ kind: "header", id: `header:${section}`, section })
    rows.push({ kind: "attention", id: `a:${attentionInboxItemKey(item)}`, item })
    previous = section
  }
  if (recent.length > 0) {
    rows.push({ kind: "header", id: "header:recent", section: "recent" })
    rows.push(...recent)
  }
  return rows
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

const HEADER_ROWS = 2
const CARD_ROWS = 3
const MAX_VISIBLE_CARDS = 6

function windowHeight({ visible, hiddenAbove, hiddenBelow }: InboxWindow): number {
  const body = visible.reduce((sum, row) => sum + (row.kind === "header" ? HEADER_ROWS : CARD_ROWS), 0)
  return body + (hiddenAbove ? HEADER_ROWS : 0) + (hiddenBelow ? HEADER_ROWS : 0) - 1
}

export function fitInboxRows(rows: readonly InboxRow[], cursor: number, room: number): InboxWindow {
  for (let budget = MAX_VISIBLE_CARDS; budget > 1; budget--) {
    const fitted = windowInboxRows(rows, cursor, budget)
    if (windowHeight(fitted) <= room) return fitted
  }
  return windowInboxRows(rows, cursor, 1)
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
      !item.later &&
      (isRoutineInboxState(item.state) || item.taskId === null || liveTasks.has(item.taskId)) &&
      isAvailable(item),
  )
  if (ordered.length === 0) return null
  const currentKey = current.taskId === null ? null : attentionInboxItemKey(current)
  const currentIndex =
    currentKey === null ? -1 : ordered.findIndex((item) => attentionInboxItemKey(item) === currentKey)
  if (currentIndex < 0) return ordered[0] ?? null
  if (ordered.length === 1) return ordered[0] ?? null
  return ordered[(currentIndex + 1) % ordered.length] ?? null
}
