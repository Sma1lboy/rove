import type { TaskRow } from "rove-bridge/protocol"
import type { AppModel } from "../../model.ts"
import { enterWorkspace } from "../../shell/layout.ts"
import { createStore } from "../../store.ts"
import { deliver } from "../../transcript/outbox-store.ts"
import { isBot, isConversation } from "../bots.ts"

export interface ConversationPins {
  readonly engine: string
  readonly model?: string
  readonly effort?: string
}

export const DRAFT_TAB = "new-conversation"
export const newConversation = createStore<string | null>(null)
export const draftPins = createStore<ConversationPins | null>(null)

export function mainChatOf(tasks: readonly TaskRow[], task: TaskRow): TaskRow | undefined {
  return isConversation(task) ? tasks.find((row) => row.id === task.parentTaskId && isBot(row)) : undefined
}

export function openMainChat(model: AppModel, task: TaskRow): void {
  newConversation.set(null)
  model.select(task.id)
  enterWorkspace()
}

export function startConversation(model: AppModel, task: TaskRow): void {
  const main = mainChatOf(model.tasks.get()?.tasks ?? [], task) ?? task
  openMainChat(model, main)
  draftPins.set(null)
  newConversation.set(main.id)
}

const TITLE_MAX = 48
export function conversationTitle(prompt: string): string {
  const chars = [...(prompt.split("\n").find((line) => line.trim()) ?? "").trim()]
  return chars.length > TITLE_MAX ? `${chars.slice(0, TITLE_MAX).join("").trimEnd()}…` : chars.join("")
}

export async function sendFirst(model: AppModel, bot: TaskRow, prompt: string, bring: boolean): Promise<void> {
  const { taskId } = await model.client.request<{ taskId: string }>("bots.chatNew" as never, {
    taskId: bot.id,
    title: conversationTitle(prompt),
    ...(bring ? { bring } : {}),
    ...draftPins.get(),
  })
  if (newConversation.get() === bot.id) {
    model.select(taskId)
    newConversation.set(null)
  }
  void deliver(model, taskId, "tab-1", prompt, false).catch(() => {})
}
