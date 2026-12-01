import type { TabsSnapshotKv } from "@sma1lboy/rove-client/tabs/terminal-tabs-persist.ts"
import { adoptTabs } from "@sma1lboy/rove-core/tabs/tabs-adopt.ts"
import type { TabsState } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { knownTabsState, requestTabAdopt, setTaskTabs, takeUnclaimedTabAdopt } from "./terminal-tabs-shared"

export function adoptTaskTabs(kv: TabsSnapshotKv, taskId: string, tabIds: readonly string[]): boolean {
  if (tabIds.length === 0) return false
  requestTabAdopt(taskId, tabIds)
  const unclaimed = takeUnclaimedTabAdopt()
  if (!unclaimed) return false

  const state = knownTabsState(kv, taskId)
  const empty: TabsState = { tabs: [], activeId: tabIds[0] as string, nextOrdinal: 1 }
  const next = adoptTabs(state ?? empty, tabIds)
  if (state && next === state) return false

  setTaskTabs(taskId, next)
  return true
}
