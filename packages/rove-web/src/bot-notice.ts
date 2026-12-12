import type { TabRow, TaskRow } from "rove-bridge/protocol"
import { isBot } from "./bots.ts"
import type { AppModel } from "./model.ts"

type Tabs = readonly Pick<TabRow, "id" | "kind">[]

export function botNoticeTab(task: TaskRow, tabs?: Tabs): string | undefined {
  const status = task.rowStatus
  if (status && status.state === task.activity?.state) {
    const matches = Object.entries(task.tabStatus ?? {}).filter(
      ([, tab]) => tab.kind === status.kind && tab.state === status.state && tab.since === status.since,
    )
    if (matches.length) return matches.length === 1 ? matches[0]?.[0] : undefined
  }
  const engines = tabs?.filter((tab) => tab.kind === "engine")
  return engines?.length === 1 ? engines[0]?.id : undefined
}

export function openBotNotice(model: AppModel, taskId: string, tabId: string | undefined): boolean {
  const task = model.tasks.get()?.tasks.find((row) => row.id === taskId)
  if (!task || !isBot(task) || task.archived || task.deleting || task.noWorktree) return false
  const tabs = model.tabs.get()[taskId]
  if (!tabId || (tabs && !tabs.some((tab) => tab.id === tabId && tab.kind === "engine"))) return false
  model.select(taskId, tabId)
  return true
}
