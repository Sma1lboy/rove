import type { TaskRow } from "rove-bridge/protocol"

export function tabAtMenu(task: TaskRow | null | undefined, tabId: string | null, leafId?: string): boolean {
  const status = tabId ? task?.tabStatus?.[tabId] : undefined
  return status?.kind === "needs-input" && (status.pane === undefined || status.pane === leafId)
}
