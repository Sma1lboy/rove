import type { GateWait } from "../contracts/gate-contracts.ts"
import { refusedAtMenu } from "../contracts/protocol.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import type { DaemonRuntimeAdapter } from "../runtime/runtime.ts"

const DETAIL_MAX = 240

export const waitDetail = (value: unknown): { detail?: string } =>
  typeof value === "string" && value.trim() ? { detail: value.trim().slice(0, DETAIL_MAX) } : {}

export async function reopenToSend(
  runtime: Pick<DaemonRuntimeAdapter, "reopenTab">,
  socketPath: string | undefined,
  taskId: string,
  tabId: string,
  since?: number,
): Promise<GateWait | undefined> {
  if (!runtime.reopenTab || !socketPath) return { reason: "failed" }
  try {
    const result = await runtime.reopenTab(socketPath, taskId, tabId, ...(since === undefined ? [] : [since]))
    return result === "reopened" || result === "alive" ? undefined : { reason: result }
  } catch (err) {
    if (err instanceof Error && "code" in err) {
      if (err.code === "TAB_NOT_FOUND") return { reason: "closed" }
      if (err.code === "TASK_ARCHIVED") return { reason: "archived" }
    }
    if (refusedAtMenu(err))
      return { reason: "menu", ...waitDetail((err as { data?: { needs?: unknown } }).data?.needs) }
    logDaemonError("reopen-to-send", err)
    return { reason: "failed", ...waitDetail(err instanceof Error ? err.message : String(err)) }
  }
}
