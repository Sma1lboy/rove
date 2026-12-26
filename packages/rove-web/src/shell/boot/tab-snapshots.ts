import type { TabRow } from "rove-bridge/protocol"
import type { AppModel } from "../../model.ts"

export function tabSnapshots(model: Pick<AppModel, "tabs" | "refreshTabsNow">) {
  const timers = new WeakMap<TabRow, ReturnType<typeof setTimeout>>()
  return (rows: readonly (readonly [string, readonly TabRow[]])[]) => {
    const before = model.tabs.get()
    for (const [taskId, tabs] of rows) {
      for (const tab of before[taskId] ?? []) if (tab.updating) clearTimeout(timers.get(tab))
      for (const tab of tabs) {
        const { id, updating } = tab
        if (!updating) continue
        const timer = setTimeout(() => {
          const current = model.tabs.get()
          const latest = current[taskId]
          if (!latest?.some((tab) => tab.id === id && tab.updating === updating)) return
          const expired = latest.map((tab) => (tab.id === id ? { ...tab, updating: undefined } : tab))
          model.tabs.set({ ...current, [taskId]: expired })
          void model.refreshTabsNow(taskId)
        }, updating.remainingMs)
        timers.set(tab, timer)
      }
    }
    model.tabs.set({ ...before, ...Object.fromEntries(rows) })
  }
}
