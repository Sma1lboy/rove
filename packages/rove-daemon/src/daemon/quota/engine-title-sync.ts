import { runsBot } from "../contracts/bot-rows.ts"
import type { DaemonOrchestrator, VendorId } from "../contracts/contracts.ts"
import type { SharedTabs, TabRow } from "../stores/tabs-ops.ts"

export interface EngineTitleSyncDeps {
  readonly orch: Pick<DaemonOrchestrator, "getTask" | "setTitle">
  readonly tabsOf: (taskId: string) => SharedTabs | null
  readonly conversationTitle: (tab: TabRow, vendor: VendorId, rawTitle: string) => string | null
  readonly defaultVendor: VendorId
}

export async function syncEngineTitle(
  deps: EngineTitleSyncDeps,
  taskId: string,
  tabId: string,
  rawTitle: string,
): Promise<void> {
  if (!rawTitle.trim()) return
  const task = deps.orch.getTask(taskId)
  if (!task || runsBot(task.connector)) return
  const alias = task.ptyAlias
  const tabs = deps.tabsOf(alias?.taskId ?? taskId)?.tabs ?? []
  const tab = alias ? tabs.find((t) => t.id === alias.tabId) : tabs.find((t) => t.kind === "engine")
  if (!tab || tab.id !== tabId) return
  const named = deps.conversationTitle(tab, task.vendor ?? deps.defaultVendor, rawTitle)?.trim()
  if (!named || named === task.engineTitle) return
  await deps.orch.setTitle(taskId, named, { fromEngine: true })
}
