import type { TabRow, TaskRow, TasksPayload } from "rove-bridge/protocol"
import { availableAttention } from "../inbox/inbox.ts"
import type { Selection } from "../model.ts"
import { isBot } from "./bots.ts"

type ChatTabs = Readonly<Record<string, readonly Pick<TabRow, "id" | "kind">[]>>

export function nextBotReply(
  payload: TasksPayload | null,
  tabs: ChatTabs,
  current: Selection,
): { bot: TaskRow; tabId: string; count: number } | undefined {
  const bots = new Map(
    payload?.tasks.filter((task) => isBot(task) && !task.routine && !task.archived).map((task) => [task.id, task]),
  )
  const chats = new Map<string, { bot: TaskRow; tabId: string }>()
  const unread = availableAttention(payload, tabs)
    .filter((row) => row.state === "turn_complete" && row.unread && !row.later)
    .sort((a, b) => a.at - b.at)
  for (const row of unread) {
    const bot = row.taskId ? bots.get(row.taskId) : undefined
    const engines = bot && tabs[bot.id]?.filter((tab) => tab.kind === "engine")
    const tabId = row.tabId ?? (engines?.length === 1 ? engines[0]?.id : undefined)
    if (!bot || !tabId || !engines?.some((tab) => tab.id === tabId)) continue
    if (bot.id === current.taskId && tabId === current.tabId) continue
    chats.set(`${bot.id}::${tabId}`, { bot, tabId })
  }
  const next = chats.values().next().value
  return next && { ...next, count: chats.size }
}
