import type { TaskRow } from "rove-bridge/protocol"
import type { AppModel } from "../../model.ts"
import { enterWorkspace } from "../../shell/layout.ts"
import { createStore } from "../../store.ts"
import { deliver } from "../../transcript/outbox-store.ts"
import { refsAsText } from "../../transcript/refs/session-refs.ts"
import { isBot, isConversation } from "../bots.ts"
import { composerFoot, settleComposer } from "./draft-motion.ts"

export interface ConversationPins {
  readonly engine: string
  readonly model?: string
  readonly effort?: string
}

export const DRAFT_TAB = "new-conversation"
export const newConversation = createStore<string | null>(null)
export interface ConversationDraft {
  readonly pins?: ConversationPins
  readonly bring?: boolean
}
export const conversationDrafts = createStore<Readonly<Record<string, ConversationDraft>>>({})
export const editDraft = (botTaskId: string, patch: ConversationDraft): void => {
  const all = conversationDrafts.get()
  conversationDrafts.set({ ...all, [botTaskId]: { ...all[botTaskId], ...patch } })
}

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
  const foot = composerFoot()
  openMainChat(model, main)
  newConversation.set(main.id)
  settleComposer(foot)
}

const TITLE_MAX = 48
export function conversationTitle(prompt: string): string {
  const chars = [...(prompt.split("\n").find((line) => line.trim()) ?? "").trim()]
  return chars.length > TITLE_MAX ? `${chars.slice(0, TITLE_MAX).join("").trimEnd()}…` : chars.join("")
}

export async function sendFirst(model: AppModel, bot: TaskRow, prompt: string): Promise<void> {
  const { pins, bring } = conversationDrafts.get()[bot.id] ?? {}
  /* act-ok: 3 new conversation form has busy */
  const { taskId } = await model.client.request<{ taskId: string }>("bots.chatNew" as never, {
    taskId: bot.id,
    title: conversationTitle(refsAsText(prompt)),
    ...(bring ? { bring } : {}),
    ...pins,
  })
  const { [bot.id]: _sent, ...rest } = conversationDrafts.get()
  conversationDrafts.set(rest)
  if (newConversation.get() === bot.id) {
    const foot = composerFoot()
    model.select(taskId)
    newConversation.set(null)
    settleComposer(foot)
  }
  void deliver(model, taskId, "tab-1", prompt, false).catch(() => {})
}
