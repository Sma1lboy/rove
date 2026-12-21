import { liveSourceProtocol, planWorktreeHandoff } from "@sma1lboy/rove-core/engine/session/session-handoff-plan.ts"
import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import { taskCwd } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import { readDaemonTabs, readTabsSnapshot } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { daemonOf } from "../handlers/handler-helpers.ts"
import { ApiError, type VerbContext, helpStep } from "../verbs/types.ts"

export async function handoffBrief(
  ctx: VerbContext,
  task: SerializedTask,
  tabId: string,
  verb: "add" | "send",
): Promise<string> {
  if (!/^tab-[A-Za-z0-9-]+$/.test(tabId)) {
    throw new ApiError(`the tab to hand over must be a tab id like tab-2 (got ${JSON.stringify(tabId)})`, "BAD_TAB")
  }
  const tabs = (await readDaemonTabs(daemonOf(ctx), task.id))?.tabs ?? readTabsSnapshot(task.id)?.tabs ?? []
  const source = tabs.find((t) => t.id === tabId)
  if (!source) throw new ApiError(`task ${task.id} has no tab ${tabId}`, "TAB_NOT_FOUND", { taskId: task.id, tabId })
  if (source.kind !== "engine") {
    throw new ApiError(`${tabId} is not an engine conversation; nothing to hand over`, "BAD_FLAG", helpStep(verb))
  }
  const tabVendor = (source.vendor ?? task.vendor) as VendorId
  const plan = await planWorktreeHandoff(
    source,
    liveSourceProtocol(source, tabVendor),
    taskCwd(task),
    task.title,
    false,
    task,
  )
  if (plan.kind === "handoff") return plan.prompt
  throw new ApiError(
    plan.kind === "no-transcript"
      ? t("terminal.tab.transcriptNotFound", { engine: plan.engine, tab: tabId })
      : `${tabId} has no conversation yet; send the prompt directly`,
    plan.kind === "no-transcript" ? "NO_TRANSCRIPT" : "NO_CONVERSATION",
    { taskId: task.id, tabId },
  )
}
