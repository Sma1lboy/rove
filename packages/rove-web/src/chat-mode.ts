import type { Column } from "./panel-model.ts"
import { createStore } from "./store.ts"

const SIDEBAR_KEY = "rove.web.chatSidebar"
const MODE_KEY = "rove.web.chatMode"

export const chatSidebar = createStore(localStorage.getItem(SIDEBAR_KEY) === "1")
export const chatMode = createStore(localStorage.getItem(MODE_KEY) === "1")

export function setChatSidebar(on: boolean): void {
  chatSidebar.set(on)
  localStorage.setItem(SIDEBAR_KEY, on ? "1" : "0")
  if (on) setChatMode(false)
}

export function setChatMode(on: boolean): void {
  chatMode.set(on)
  localStorage.setItem(MODE_KEY, on ? "1" : "0")
}

export const sideColumns = (columns: readonly Column[], narrow: boolean): readonly Column[] =>
  narrow || chatSidebar.get() ? columns : columns.filter((col) => col.kind !== "chat")
