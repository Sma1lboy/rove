import type { TabsSnapshotKv } from "@sma1lboy/rove-client/tabs/terminal-tabs-persist.ts"
import { moveTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { knownTabsState, requestTabMove, setTaskTabs, takeUnclaimedTabMove } from "./terminal-tabs-shared"

export function moveTaskTab(kv: TabsSnapshotKv, taskId: string, tabId: string, delta: -1 | 1): boolean {
  requestTabMove(taskId, tabId, delta)
  const unclaimed = takeUnclaimedTabMove()
  if (!unclaimed) return true

  const state = knownTabsState(kv, taskId)
  if (!state) return false
  const next = moveTab(state, tabId, delta)
  if (next === state) return false
  setTaskTabs(taskId, next)
  return true
}
