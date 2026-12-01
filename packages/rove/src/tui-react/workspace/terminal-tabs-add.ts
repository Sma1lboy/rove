import { type TabsSnapshotKv, terminalTabsKey } from "@sma1lboy/rove-client/tabs/terminal-tabs-persist.ts"
import { loadStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { absorbTab } from "@sma1lboy/rove-core/tabs/tabs-adopt.ts"
import type { CommandTab, EngineTab, TabsState } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import {
  knownTabsState,
  reportTabsDelta,
  requestTabAdd,
  setTaskTabs,
  takeUnclaimedTabAdd,
} from "./terminal-tabs-shared"

function savedTabs(taskId: string): TabsState | null {
  const saved = loadStateFile()[terminalTabsKey(taskId)] as TabsState | null | undefined
  return saved && Array.isArray(saved.tabs) ? saved : null
}

export function addTaskTab(kv: TabsSnapshotKv, taskId: string, tab: EngineTab | CommandTab): void {
  requestTabAdd(taskId, tab)
  if (!takeUnclaimedTabAdd()) return

  const known = knownTabsState(kv, taskId)
  const state = known ?? savedTabs(taskId)
  if (!state) return
  const next = absorbTab(state, tab)
  if (next === state && known) return
  setTaskTabs(taskId, next)
  reportTabsDelta(taskId, state.tabs, next.tabs)
}
