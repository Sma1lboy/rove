import { t } from "../../i18n/index.ts"
import { requestErrorText } from "../../lib/request-error.ts"
import type { AppModel } from "../../model.ts"
import { wroteUnder } from "../../terminal/composer/question-hold.ts"
import { draftKey, getDraft, setDraft } from "../../terminal/composer/term-drafts.ts"
import { toast } from "../../ui.ts"
import { liveKey } from "../headless-live.ts"
import { edit } from "../outbox-store.ts"

export const followUpKey = (item: { readonly followUp?: string; readonly once?: string }): string | undefined =>
  item.followUp ?? item.once

export function dropFollowUp(key: string, id: string): void {
  edit(key, (items) => items.filter((item) => followUpKey(item) !== id))
}

export function putBack(taskId: string, tabId: string, text: string, ask?: string): void {
  const box = draftKey(taskId, tabId)
  if (ask !== undefined && !getDraft(box).trim()) wroteUnder(box, ask)
  const typed = getDraft(box)
  setDraft(box, typed.trim() ? `${typed.trimEnd()}\n${text}` : text)
}

export async function cancelFollowUp(model: AppModel, taskId: string, tabId: string, id: string): Promise<boolean> {
  const reply = await model.client
    .request<{ cancelled?: boolean; reason?: string }>("queue.cancel", { id, taskId, tabId, followUp: true })
    .catch((err) => {
      toast(requestErrorText(err), "error")
      return null
    })
  if (reply?.cancelled === true) {
    dropFollowUp(liveKey(taskId, tabId), id)
    return true
  }
  if (reply) toast(t(reply.reason === "sending" ? "chatbar.queuePasting" : "chatbar.queueGone"), "error")
  return false
}

export async function sendFollowUpNow(model: AppModel, taskId: string, tabId: string, id: string): Promise<void> {
  const reply = await model.client.request<{ sending?: boolean; reason?: string }>("tab.interrupt", {
    taskId,
    tabId,
    followUp: id,
  })
  if (reply?.sending === false)
    throw new Error(t(reply.reason === "sending" ? "chatbar.queuePasting" : "chatbar.queueGone"))
}
