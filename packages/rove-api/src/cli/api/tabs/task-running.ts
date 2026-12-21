import { isHostedTaskKey, sessionArgvNamesEngine } from "@sma1lboy/rove-core/engine/session/hosted-session-host.ts"
import type { TaskSessionRow } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { TabsState } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"

export function hasLiveEngineTab(
  snapshot: TabsState | undefined,
  taskId: string,
  sessions: readonly TaskSessionRow[],
  engineAlive?: ReadonlyMap<string, boolean>,
  engineBin?: string,
): boolean {
  const labelled = new Set((snapshot?.tabs ?? []).filter((t) => t.kind === "engine").map((t) => t.id))
  return sessions.some((s) => {
    if (s.alive !== true || !isHostedTaskKey(s.key, taskId)) return false
    if (engineAlive?.get(s.key) === false) return false
    if (s.key === `${taskId}::tab-1`) return true
    const tabId = s.key.slice(taskId.length + 2)
    return labelled.has(tabId) || sessionArgvNamesEngine(s.command, engineBin)
  })
}
