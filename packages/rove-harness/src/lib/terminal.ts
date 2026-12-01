import { withWebTokenQuery } from "./web-token.ts"

export type PtyMode = "engine" | "shell"

function ptyWsBase(): string {
  return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}`
}

export function ptyUrl(
  tabId: string,
  taskId: string,
  mode: PtyMode,
  cols: number,
  rows: number,
): string {
  const q = new URLSearchParams({
    tab: tabId,
    taskId,
    mode,
    cols: String(cols),
    rows: String(rows),
  })
  return withWebTokenQuery(`${ptyWsBase()}/pty?${q.toString()}`)
}
