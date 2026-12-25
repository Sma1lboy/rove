import { screenChatParser } from "@sma1lboy/rove-core/engine/screen/screen-chat.ts"
import type { AppModel } from "../model.ts"
import { createStore } from "../store.ts"
import { forgetTerminalPicks, isMain, narrowView, openNarrowView } from "./panel-layout.ts"

const KEY = "rove.phoneChatFirst"

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === "1"
  } catch {
    return false
  }
}

export const phoneChatFirst = createStore<boolean>(read())

type Sessions = Pick<AppModel, "tabs" | "tasks" | "selection">

export function opensInChat(model: Sessions, taskId: string | null, tabId: string | null): boolean {
  if (!phoneChatFirst.get() || !taskId || !tabId) return false
  const task = model.tasks.get()?.tasks.find((row) => row.id === taskId)
  const tab = model.tabs.get()[taskId]?.find((row) => row.id === tabId)
  if (!task || task.connector || (tab && tab.kind !== "engine")) return false
  const engine = tab?.engineProtocol ?? task.engine?.protocol ?? task.engine?.id
  return screenChatParser(engine ?? undefined) !== null
}

export function setPhoneChatFirst(model: Sessions, on: boolean): void {
  try {
    if (on) localStorage.setItem(KEY, "1")
    else localStorage.removeItem(KEY)
  } catch {}
  phoneChatFirst.set(on)
  if (on) forgetTerminalPicks()
  const { taskId, tabId } = model.selection.get()
  if (isMain(narrowView.get())) openNarrowView(taskId, tabId, opensInChat(model, taskId, tabId))
}
