import { deliverToSession } from "../browser/browser-deliver.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { isChatMode } from "../transcript/chat-mode.ts"
import { toast } from "../ui.ts"

function engineTab(model: AppModel, taskId: string): string | undefined {
  const picked = model.engineTarget(taskId).tabId
  return picked ?? model.tabs.get()[taskId]?.find((row) => row.kind === "engine")?.id
}

export async function prefillEngine(model: AppModel, taskId: string, text: string): Promise<boolean> {
  const tab = engineTab(model, taskId)
  if (!tab) {
    toast(t("files.stripNoEngine"), "error")
    return false
  }
  try {
    if (!isChatMode(taskId) && model.selection.get().tabId !== tab) model.select(taskId, tab)
    const delivered = await deliverToSession(model, taskId, { text, tabId: tab })
    if (!delivered) {
      toast(t("files.stripNoEngine"), "error")
      return false
    }
    toast(t("files.stripFilled"))
    return true
  } catch (err) {
    toast(err instanceof Error ? err.message : String(err), "error")
    return false
  }
}
