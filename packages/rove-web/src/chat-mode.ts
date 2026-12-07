import type { Column } from "./panel-model.ts"
import { createStore, useStore } from "./store.ts"

const SIDEBAR_KEY = "rove.web.chatSidebar"
const MODE_KEY = "rove.web.chatModeTasks"
const MODE_KEPT = 200

export const chatSidebar = createStore(localStorage.getItem(SIDEBAR_KEY) === "1")
function readModes(): readonly string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(MODE_KEY) ?? "[]")
    return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string") : []
  } catch {
    return []
  }
}

const chatModes = createStore<readonly string[]>(readModes())

export function setChatSidebar(on: boolean): void {
  chatSidebar.set(on)
  localStorage.setItem(SIDEBAR_KEY, on ? "1" : "0")
  if (on) saveModes([])
}

function saveModes(ids: readonly string[]): void {
  chatModes.set(ids)
  localStorage.setItem(MODE_KEY, JSON.stringify(ids))
}

export function setChatMode(taskId: string, on: boolean): void {
  const rest = chatModes.get().filter((id) => id !== taskId && id !== `!${taskId}`)
  saveModes([...rest, on ? taskId : `!${taskId}`].slice(-MODE_KEPT))
}

export function useChatMode(taskId: string | undefined, byDefault = false): boolean {
  const ids = useStore(chatModes)
  if (taskId === undefined || ids.includes(`!${taskId}`)) return false
  return byDefault || ids.includes(taskId)
}

export const sideColumns = (columns: readonly Column[], narrow: boolean): readonly Column[] =>
  narrow || chatSidebar.get() ? columns : columns.filter((col) => col.kind !== "chat")
