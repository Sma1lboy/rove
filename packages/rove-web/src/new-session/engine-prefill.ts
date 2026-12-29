import type { TaskRow } from "rove-bridge/protocol"
import { engineShown, showSessionTab } from "../blocks/block-state.ts"
import { BridgeRequestError } from "../bridge.ts"
import { deliverToSession, sessionShown } from "../browser/browser-deliver.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { narrowTo } from "../panels/panel-layout.ts"
import { isNarrow } from "../shell/layout.ts"
import { toast } from "../ui.ts"

export function engineTab(model: AppModel, taskId: string): string | undefined {
  const picked = model.engineTarget(taskId).tabId
  return picked ?? model.tabs.get()[taskId]?.find((row) => row.kind === "engine")?.id
}

export const agentOf = (task: Pick<TaskRow, "engine"> | undefined): string => task?.engine?.name ?? t("files.someAgent")

const SHOW_MS = 3000
const SHOW_POLL_MS = 50

async function shownSoon(taskId: string, tab: string): Promise<boolean> {
  for (const until = Date.now() + SHOW_MS; !sessionShown(taskId, tab); ) {
    if (Date.now() > until) return false
    await new Promise((resolve) => setTimeout(resolve, SHOW_POLL_MS))
  }
  return true
}

export function showEngine(model: AppModel, taskId: string, tab: string | undefined): void {
  const shown = model.selection.get()
  if (shown.taskId !== taskId || (tab !== undefined && shown.tabId !== tab && !engineShown(taskId, tab)))
    model.select(taskId, tab)
  if (isNarrow()) narrowTo(taskId, "terminal")
  else showSessionTab(taskId, tab ? { tabId: tab } : {})
}

export async function prefillEngine(model: AppModel, taskId: string, text: string): Promise<boolean> {
  const tab = engineTab(model, taskId)
  if (!tab) {
    toast(t("files.stripNoEngine"), "error")
    return false
  }
  try {
    showEngine(model, taskId, tab)
    if (!(await shownSoon(taskId, tab))) {
      toast(t("files.stripNoEngine"), "error")
      return false
    }
    const delivered = await deliverToSession(model, taskId, { text, tabId: tab })
    if (delivered === "none") toast(t("files.stripNoEngine"), "error")
    if (delivered !== "sent") return false
    toast(t("files.stripFilled"))
    return true
  } catch (err) {
    toast(err instanceof Error ? err.message : String(err), "error")
    return false
  }
}

export type AgentAsk = "conflicts" | "landConflicts" | "comments" | "behind"

export async function askAgent(model: AppModel, taskId: string, kind: AgentAsk): Promise<void> {
  try {
    const { prompt } = await model.client.request<{ prompt: string }>("task.prompt", { taskId, kind })
    await prefillEngine(model, taskId, prompt)
  } catch (err) {
    if (kind === "behind" && err instanceof BridgeRequestError && err.code === "BAD_ARGS")
      return toast(t("review.notSupported"), "error")
    toast(err instanceof Error ? err.message : String(err), "error")
  }
}
