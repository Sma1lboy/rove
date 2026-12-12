import { useLayoutEffect, useRef } from "react"
import type { TabRow } from "rove-bridge/protocol"
import { isBot } from "./bots.ts"
import { t } from "./i18n/index.ts"
import { type AppModel, selectedRow } from "./model.ts"
import { dialog, page, toast } from "./ui.ts"

export async function openRoutineRun(
  model: AppModel,
  taskId: string,
  tabId: string | undefined,
  active: () => boolean,
) {
  const task = () => selectedRow(model.tasks.get(), taskId)
  const available = () => {
    const row = task()
    return row && !row.deleting && !row.noWorktree
  }
  if (!available()) return false
  let target = tabId
  if (tabId || isBot(task())) {
    const reply = await model.client.request<{ tabs: TabRow[] }>("task.tabs", { taskId }).catch(() => null)
    if (!Array.isArray(reply?.tabs) || !active()) return false
    const engines = reply.tabs.filter((tab) => tab.kind === "engine")
    target = tabId ? engines.find((tab) => tab.id === tabId)?.id : engines.length === 1 ? engines[0]?.id : undefined
    if (!target) return false
    const known = () => model.tabs.get()[taskId]?.some((tab) => tab.kind === "engine" && tab.id === target)
    if (!known()) {
      await model.refreshTabsNow(taskId)
      if (!known()) return false
    }
  }
  if (!active() || !available()) return false
  page.set(null)
  model.select(taskId, target)
  return true
}

export function useOpenRoutineRun(model: AppModel, routineId: string | undefined, sheet: boolean) {
  const intent = useRef(0)
  // biome-ignore lint/correctness/useExhaustiveDependencies: changing the detail or closing its sheet invalidates pending reads.
  useLayoutEffect(
    () => () => {
      intent.current++
    },
    [routineId, sheet],
  )
  return (taskId: string, tabId?: string) => {
    const token = ++intent.current
    const active = () => intent.current === token && page.get() === "routines" && !dialog.get()
    void openRoutineRun(model, taskId, tabId, active).then((opened) => {
      if (!opened && active()) toast(t("runLog.unavailableTab"), "warning")
    })
  }
}
