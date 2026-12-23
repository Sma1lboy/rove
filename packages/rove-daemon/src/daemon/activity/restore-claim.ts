import type { AttentionInboxState, EngineActivityKind } from "../contracts/contracts.ts"
import type { AttentionInboxStore } from "../stores/attention-inbox.ts"
import type { DaemonActivityRegistry } from "./activity-registry.ts"

const KIND: Partial<Record<AttentionInboxState, EngineActivityKind>> = {
  permission_needed: "awaiting-input",
  error: "turn-failed",
  rate_limited: "turn-failed",
}

export function claimRestorer(
  inbox: Pick<AttentionInboxStore, "snapshot">,
  activity: Pick<DaemonActivityRegistry, "report" | "reportScreen" | "hasHookSince" | "stateOf">,
): (taskId: string, tabId: string) => void {
  const seen = new Set<string>()
  return (taskId, tabId) => {
    const key = `${taskId}::${tabId}`
    if (seen.has(key)) return
    seen.add(key)
    for (const item of inbox.snapshot()) {
      const kind = KIND[item.state]
      if (!kind || item.movedOn || item.taskId !== taskId || item.detail?.pane) continue
      if (item.tabId === null)
        activity.report(taskId, kind, item.detail, undefined, undefined, undefined, undefined, item.at)
      if (item.tabId !== tabId) continue
      if (activity.stateOf(taskId, tabId) === item.state || activity.hasHookSince(taskId, tabId, item.at)) continue
      if (item.detail?.screen) activity.reportScreen(taskId, tabId, true, item.at)
      else activity.report(taskId, kind, item.detail, tabId, undefined, undefined, item.at, item.at)
    }
  }
}
