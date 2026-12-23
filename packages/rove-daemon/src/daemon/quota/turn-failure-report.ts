import type { RoveDaemonClient } from "../../client/index.ts"
import type { DaemonActivityRegistry } from "../activity/activity-registry.ts"
import type { DaemonOrchestrator } from "../contracts/contracts.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import type { DaemonRuntimeAdapter } from "../runtime/runtime.ts"
import type { SharedTabs } from "../stores/tabs-ops.ts"

type Link = Pick<RoveDaemonClient, "request">

const READS = 5
const READ_GAP_MS = 400

export function failureReporter(
  orch: Pick<DaemonOrchestrator, "getTask">,
  runtime: Pick<DaemonRuntimeAdapter, "readTurnFailure">,
  link: Link | (() => Link),
  activity: Pick<DaemonActivityRegistry, "entryOf">,
  tabsOf?: (taskId: string) => SharedTabs | null,
): (taskId: string, tabId: string, at: number) => Promise<boolean> {
  return async (taskId, tabId, at) => {
    const tab = tabsOf?.(taskId)?.tabs.find((row) => row.id === tabId)
    const vendor = typeof tab?.vendor === "string" ? tab.vendor : orch.getTask(taskId)?.vendor
    const known = activity.entryOf(taskId, tabId)?.session
    const id = known?.id ?? (typeof tab?.sessionId === "string" ? tab.sessionId : undefined)
    if (!runtime.readTurnFailure || (!id && !known?.transcriptPath)) return false
    try {
      for (let read = 0; read < READS; read++) {
        if (read > 0) await Bun.sleep(READ_GAP_MS)
        const reading = runtime.readTurnFailure(vendor, {
          ...(id ? { id } : {}),
          ...(known?.transcriptPath ? { transcriptPath: known.transcriptPath } : {}),
        })
        if (!reading) return false
        const detail = await reading
        if (!detail) continue
        const rpc = typeof link === "function" ? link() : link
        await rpc.request("engine.reportEvent", { kind: "turn-failed", taskId, tabId, detail, at })
        return true
      }
    } catch (err) {
      logDaemonError("turn-failure-read", err)
    }
    return false
  }
}
