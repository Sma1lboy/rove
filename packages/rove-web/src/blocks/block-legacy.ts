import type { TaskPanel } from "../panels/panel-model.ts"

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

const onTerminal = new Set<string>()

export const opensOnTerminal = (taskId: string): boolean => onTerminal.has(taskId)

export function openOnChat(taskId: string): void {
  onTerminal.delete(taskId)
}

export function openOnTerminal(taskId: string): void {
  onTerminal.add(taskId)
}
