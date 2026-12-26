import type { TabRow, TaskRow } from "rove-bridge/protocol"
import type { AppModel } from "../../model.ts"
import { type NavRow, tabLabel } from "../../rail/rail.ts"
import { enterWorkspace } from "../../shell/layout.ts"
import { createStore } from "../../store.ts"
import { botTab, isBot } from "../bots.ts"

export type ConversationRow = Extract<NavRow, { kind: "conversation" }>

export const newConversation = createStore<string | null>(null)
export const DRAFT_TAB = "new-conversation"

export function conversationTabs(task: TaskRow, tabs: readonly TabRow[] = []): readonly TabRow[] {
  if (!isBot(task)) return []
  const main = botTab(tabs)
  return tabs.filter((tab) => tab.kind === "engine" && tab.id !== main)
}

export function openConversation(model: AppModel, taskId: string, tabId: string): void {
  newConversation.set(null)
  model.select(taskId, tabId)
  enterWorkspace()
}

export function openMainChat(model: AppModel, task: TaskRow): void {
  openConversation(model, task.id, botTab(model.tabs.get()[task.id] ?? []))
}

export function startConversation(model: AppModel, task: TaskRow): void {
  openMainChat(model, task)
  newConversation.set(task.id)
}

const lastMoved = (task: TaskRow): number => task.rowStatus?.since ?? 0

export function withConversations(
  rows: readonly NavRow[],
  tabs: Readonly<Record<string, readonly TabRow[]>>,
): readonly NavRow[] {
  const out: NavRow[] = []
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i] as NavRow
    out.push(row)
    if (row.kind !== "task" || !isBot(row.task) || row.fold?.collapsed) continue
    const depth = row.depth + 1
    const waiting = conversationTabs(row.task, tabs[row.task.id]).map(
      (tab): ConversationRow => ({
        id: `~conversation:${row.task.id}:${tab.id}`,
        kind: "conversation",
        task: row.task,
        tab,
        label: tabLabel(tab),
        depth,
        ...(row.machine === undefined ? {} : { machine: row.machine }),
      }),
    )
    waiting.sort((a, b) => (b.tab.status?.since ?? 0) - (a.tab.status?.since ?? 0))
    for (let next = rows[i + 1]; next && "depth" in next && next.depth > row.depth; next = rows[i + 1]) {
      if (next.kind === "task" && next.depth === depth && !next.task.pinned)
        while (waiting[0] && (waiting[0].tab.status?.since ?? 0) >= lastMoved(next.task))
          out.push(waiting.shift() as ConversationRow)
      out.push(next)
      i++
    }
    out.push(...waiting)
  }
  return out
}
