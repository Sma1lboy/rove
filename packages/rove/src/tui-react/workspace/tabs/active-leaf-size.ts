import { type TabsState, splitLeafPtyKey, tabPtyKeyFor } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { getDefaultPtyRegistry } from "../../../tui/panes/terminal/registry"

export function activeLeafCells(state: TabsState, taskId: string): { cols: number; rows: number } | null {
  const tab = state.tabs.find((x) => x.id === state.activeId)
  if (!tab) return null
  const leafId = tab.splitTree?.activeLeafId ?? "leaf-1"
  const key = splitLeafPtyKey(tabPtyKeyFor(taskId, tab), leafId)
  return getDefaultPtyRegistry().get(key)?.size ?? null
}
