import { connectIfRunning } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import type { EngineActivityDetail, EngineActivityKind } from "./hook-events.ts"

const OWNER_HERE_MS = 2 * 60_000

export function createDaemonReporter(cwd: string, engine: string, hidden = false) {
  const taskId = hidden ? undefined : process.env.ROVE_TASK_ID?.trim()
  const tabId = process.env.ROVE_TAB_ID?.trim()
  let rpc: Awaited<ReturnType<typeof connectIfRunning>> = null
  let connecting: Promise<Awaited<ReturnType<typeof connectIfRunning>>> | null = null

  const ensureClient = async () => {
    if (!taskId) return null
    if (rpc) return rpc
    if (!connecting) {
      connecting = connectIfRunning()
        .then((client) => {
          rpc = client
          return client
        })
        .catch(() => null)
        .finally(() => {
          connecting = null
        })
    }
    return connecting
  }

  return {
    async report(
      kind: EngineActivityKind,
      sessionId: string,
      transcriptPath: string,
      detail?: EngineActivityDetail,
      silent?: true,
    ): Promise<void> {
      const client = await ensureClient()
      if (!client || !taskId) return
      try {
        await client.request("engine.reportEvent", {
          taskId,
          ...(tabId ? { tabId } : {}),
          cwd,
          engine,
          kind,
          ...(sessionId ? { sessionId } : {}),
          ...(transcriptPath ? { transcriptPath } : {}),
          ...(detail ? { detail } : {}),
          ...(silent ? { silent } : {}),
        })
      } catch {
        rpc?.close()
        rpc = null
      }
    },
    async raiseGate(gate: object): Promise<boolean> {
      const client = await ensureClient()
      if (!client || !taskId) return false
      try {
        await client.request("gate.raise", { taskId, ...(tabId ? { tabId } : {}), ...gate, report: false })
        return true
      } catch {
        return false
      }
    },
    async ownerWatching(now = Date.now()): Promise<boolean> {
      const client = await ensureClient()
      if (!client || !taskId) return false
      try {
        const seen = await client.request<{ viewers: { tabId?: string }[]; ownerActiveAt?: string }>("ui.viewers", {
          taskId,
        })
        const open = seen.viewers.some((one) => !one.tabId || !tabId || one.tabId === tabId)
        return open && now - Date.parse(seen.ownerActiveAt ?? "") <= OWNER_HERE_MS
      } catch {
        return false
      }
    },
    close(): void {
      rpc?.close()
      rpc = null
    },
  }
}
