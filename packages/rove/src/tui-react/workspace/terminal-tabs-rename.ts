import type { TabsSnapshotKv } from "@sma1lboy/rove-client/tabs/terminal-tabs-persist.ts"
import { setTabTitle } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { knownTabsState, requestTabRename, setTaskTabs, takeUnclaimedTabRename } from "./terminal-tabs-shared"

export function renameTaskTab(kv: TabsSnapshotKv, taskId: string, tabId: string, title: string): boolean {
  const state = knownTabsState(kv, taskId)
  if (!state || !state.tabs.some((tab) => tab.id === tabId)) return false
  requestTabRename(taskId, tabId, title)
  const unclaimed = takeUnclaimedTabRename()
  if (!unclaimed) return true

  const next = setTabTitle(state, tabId, title)
  if (next === state) return true
  setTaskTabs(taskId, next)
  return true
}
