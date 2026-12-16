import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { streamKey } from "../terminal/term-contract.ts"
import { toast } from "../ui.ts"

const BRACKETED_PASTE = { start: "\x1b[200~", end: "\x1b[201~" } as const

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
    if (model.selection.get().tabId !== tab) model.select(taskId, tab)
    await model.client.request("term.input", {
      stream: streamKey(taskId, tab),
      data: `${BRACKETED_PASTE.start}${text}${BRACKETED_PASTE.end}`,
    })
    toast(t("files.stripFilled"))
    return true
  } catch (err) {
    toast(err instanceof Error ? err.message : String(err), "error")
    return false
  }
}
