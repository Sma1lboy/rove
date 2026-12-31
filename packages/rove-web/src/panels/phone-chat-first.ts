import { screenChatParser } from "@sma1lboy/rove-core/engine/screen/screen-chat.ts"
import { useLayoutEffect } from "react"
import type { AppModel } from "../model.ts"
import { createStore, useStore } from "../store.ts"
import { chatReadable, useChatReadable } from "../transcript/screen-chat.ts"
import { forgetPicks, isMain, narrowView, openNarrowView, settleNarrowView } from "./panel-layout.ts"

const KEY = "rove.phoneChatFirst"

function read(): boolean {
  try {
    return localStorage.getItem(KEY) !== "0"
  } catch {
    return true
  }
}

export const phoneChatFirst = createStore<boolean>(read())

type Sessions = Pick<AppModel, "tabs" | "tasks" | "selection">

export function opensInChat(model: Sessions, taskId: string | null, tabId: string | null): boolean {
  if (!phoneChatFirst.get() || !taskId || !tabId) return false
  const task = model.tasks.get()?.tasks.find((row) => row.id === taskId)
  const tab = model.tabs.get()[taskId]?.find((row) => row.id === tabId)
  if (!task || task.connector || (tab && tab.kind !== "engine")) return false
  if (tab) return chatReadable(model, taskId, tabId)
  return screenChatParser(task.engine?.protocol ?? task.engine?.id ?? undefined) !== null
}

export function usePhoneHome(model: AppModel, taskId: string | undefined): void {
  const readable = useChatReadable(model, taskId)
  const on = useStore(phoneChatFirst)
  const { taskId: at, tabId } = useStore(model.selection)
  // biome-ignore lint/correctness/useExhaustiveDependencies: what Chat can read and the setting are the cues
  useLayoutEffect(() => {
    if (taskId && taskId === at && tabId) settleNarrowView(taskId, tabId, opensInChat(model, taskId, tabId))
  }, [model, taskId, at, tabId, readable, on])
}

export function setPhoneChatFirst(model: Sessions, on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? "1" : "0")
  } catch {}
  phoneChatFirst.set(on)
  forgetPicks(on ? "terminal" : "chat")
  const { taskId, tabId } = model.selection.get()
  if (isMain(narrowView.get())) openNarrowView(taskId, tabId, opensInChat(model, taskId, tabId))
}
