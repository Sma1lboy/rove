import type { TabRow, TaskRow } from "rove-bridge/protocol"

export function tabAtMenu(task: TaskRow | null | undefined, tabId: string | null, leafId?: string): boolean {
  const status = tabId ? task?.tabStatus?.[tabId] : undefined
  return status?.kind === "needs-input" && (status.pane === undefined || status.pane === leafId)
}

export function tabAtWork(task: TaskRow | null | undefined, tab: Pick<TabRow, "id" | "status">): boolean {
  const kind = (task?.tabStatus?.[tab.id] ?? tab.status)?.kind
  return kind === "running" || kind === "needs-input" || kind === "busy"
}
