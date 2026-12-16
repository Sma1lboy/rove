import type { DaemonOrchestrator } from "../contracts/contracts.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import type { DaemonRuntimeAdapter } from "../runtime/runtime.ts"
import type { TabsStore } from "../stores/tabs-store.ts"

export function launchSessionRecorder(
  orch: Pick<DaemonOrchestrator, "getTask">,
  runtime: Pick<DaemonRuntimeAdapter, "matchLaunchedSession">,
  tabs: Pick<TabsStore, "get" | "apply">,
) {
  const retry = new WeakMap<object, number>()
  return (taskId: string, tabId: string, vendor: string) => {
    if (tabId !== "tab-1" || !runtime.matchLaunchedSession) return
    const task = orch.getTask(taskId)
    if (!task?.prompt || task.ptyAlias || Date.now() - Date.parse(task.createdAt) > 180_000) return
    const current = () => tabs.get(taskId).state?.tabs.find((t) => t.id === tabId)
    const row = current()
    if (
      row?.kind !== "engine" ||
      row.sessionId ||
      (row.vendor ?? task.vendor) !== vendor ||
      (retry.get(row) ?? 0) > Date.now()
    )
      return
    const pending = runtime.matchLaunchedSession(task, vendor)
    if (!pending) return
    retry.set(row, Number.POSITIVE_INFINITY)
    void pending
      .then((sessionId) => {
        if (!sessionId || current() !== row || orch.getTask(taskId)?.prompt !== task.prompt) return
        tabs.apply(taskId, [{ op: "patch", id: tabId, set: { sessionId, spawned: true } }])
      })
      .catch((err) => logDaemonError("launch-session", err))
      .finally(() => retry.set(row, Date.now() + 3000))
  }
}
