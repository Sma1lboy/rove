import type { TabRow, TaskRow, TasksPayload } from "rove-bridge/protocol"
import { isBot } from "./bots.ts"
import { availableAttention } from "./inbox.ts"
import type { Selection } from "./model.ts"

export function botChatShortcut(
  payload: TasksPayload | null,
  tabs: Readonly<Record<string, readonly Pick<TabRow, "id" | "kind">[]>>,
  current: Selection,
  draft?: Selection | null,
) {
  const bots = new Map(
    payload?.tasks
      .filter((task) => isBot(task) && !task.routine && !task.archived && !task.machine && !task.noWorktree)
      .map((task) => [task.id, task]),
  )
  const chats = new Map<string, { bot: TaskRow; tabId: string }>()
  const unread = availableAttention(payload, tabs)
    .filter((row) => row.state === "turn_complete" && row.unread && !row.later)
    .sort((a, b) => a.at - b.at)
  for (const row of unread) {
    const bot = row.taskId && bots.get(row.taskId)
    if (!bot) continue
    const engines = tabs[bot.id]?.filter((tab) => tab.kind === "engine")
    if (!row.tabId && engines?.length !== 1) continue
    const tabId = row.tabId ?? engines?.[0]?.id
    if (!tabId || (engines && !engines.some((tab) => tab.id === tabId))) continue
    if (bot.id === current.taskId && (!row.tabId || !current.tabId || tabId === current.tabId)) continue
    chats.set(`${bot.id}::${tabId}`, { bot, tabId })
  }
  const next = chats.values().next().value
  if (next || !draft?.taskId || !draft.tabId) return { next, count: chats.size }
  const bot = bots.get(draft.taskId)
  const here = current.taskId === draft.taskId && current.tabId === draft.tabId
  const exists = tabs[draft.taskId]?.some((tab) => tab.kind === "engine" && tab.id === draft.tabId)
  return { next: bot && !bot.deleting && !here && exists ? { bot, tabId: draft.tabId } : undefined, count: 0 }
}
