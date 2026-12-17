import type { Column } from "../panels/panel-model.ts"
import { createStore, useStore } from "../store.ts"

const SIDEBAR_KEY = "rove.web.chatSidebar"
const MODE_KEY = "rove.web.chatModeTasks"
const MODE_KEPT = 200

const storage = (): Storage | null => (typeof localStorage === "undefined" ? null : localStorage)

export const chatSidebar = createStore(storage()?.getItem(SIDEBAR_KEY) === "1")
function readModes(): readonly string[] {
  try {
    const raw: unknown = JSON.parse(storage()?.getItem(MODE_KEY) ?? "[]")
    return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string" && !id.startsWith("!")) : []
  } catch {
    return []
  }
}

const chatModes = createStore<readonly string[]>(readModes())

export function setChatSidebar(on: boolean): void {
  chatSidebar.set(on)
  storage()?.setItem(SIDEBAR_KEY, on ? "1" : "0")
  if (on) saveModes([])
}

function saveModes(ids: readonly string[]): void {
  chatModes.set(ids)
  storage()?.setItem(MODE_KEY, JSON.stringify(ids))
}

export function setChatMode(taskId: string, on: boolean): void {
  const rest = chatModes.get().filter((id) => id !== taskId)
  saveModes(on ? [...rest, taskId].slice(-MODE_KEPT) : rest)
}

export function isChatMode(taskId: string | undefined): boolean {
  return taskId !== undefined && chatModes.get().includes(taskId)
}

export function useChatMode(taskId: string | undefined): boolean {
  const ids = useStore(chatModes)
  return taskId !== undefined && ids.includes(taskId)
}

export const sideColumns = (columns: readonly Column[], narrow: boolean): readonly Column[] =>
  narrow || chatSidebar.get() ? columns : columns.filter((col) => col.kind !== "chat")
