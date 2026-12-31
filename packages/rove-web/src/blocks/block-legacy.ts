import type { TaskPanel } from "../panels/panel-model.ts"

const MODE_KEY = "rove.web.chatModeTasks"
const OPEN_KEY = "rove.web.panelOpen"
const SIDE_KEY = "rove.web.chatSidebar"

function kept(box: "sessionStorage" | "localStorage", key: string): string | null {
  try {
    return globalThis[box]?.getItem(key) ?? null
  } catch {
    return null
  }
}

export const oldLayout = (): { readonly open: boolean; readonly sideChat: boolean } => ({
  open: (kept("sessionStorage", OPEN_KEY) ?? kept("localStorage", OPEN_KEY)) === "1",
  sideChat: kept("localStorage", SIDE_KEY) === "1",
})

export function carryPanels(panels: Readonly<Record<string, TaskPanel>>, sideChat: boolean): Record<string, TaskPanel> {
  return Object.fromEntries(
    Object.entries(panels).map(([taskId, panel]) => [
      taskId,
      { ...panel, columns: panel.columns.filter((col) => col.kind !== "chat" || sideChat) },
    ]),
  )
}

let chats: Set<string> | null = null

function onChat(): Set<string> {
  if (chats) return chats
  try {
    const raw: unknown = JSON.parse(kept("localStorage", MODE_KEY) ?? "[]")
    chats = new Set(Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string") : [])
  } catch {
    chats = new Set()
  }
  return chats
}

export const leftOnChat = (taskId: string): boolean => onChat().has(taskId)

export function openOnChat(taskId: string): void {
  onChat().add(taskId)
}

export function openOnTerminal(taskId: string): void {
  onChat().delete(taskId)
}
