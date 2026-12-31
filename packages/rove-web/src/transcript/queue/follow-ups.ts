import { t } from "../../i18n/index.ts"
import { requestErrorText } from "../../lib/request-error.ts"
import type { AppModel } from "../../model.ts"
import { wroteUnder } from "../../terminal/composer/question-hold.ts"
import { draftKey, getDraft } from "../../terminal/composer/term-drafts.ts"
import { toast } from "../../ui.ts"
import { queuedIn, takeBack } from "../../unsent/take-back.ts"
import { liveKey } from "../headless-live.ts"
import { edit } from "../outbox-store.ts"
import { backToComposer } from "../uploads/refs.ts"
import { clearSendingNow, hideQueued, markSendingNow, unhideQueued } from "./hidden.ts"

export const followUpKey = (item: { readonly followUp?: string; readonly once?: string }): string | undefined =>
  item.followUp ?? item.once

export function dropFollowUp(key: string, id: string): void {
  edit(key, (items) => items.filter((item) => followUpKey(item) !== id))
}

export function putBack(model: AppModel, taskId: string, tabId: string, text: string, ask?: string): void {
  const box = draftKey(taskId, tabId)
  if (ask !== undefined && !getDraft(box).trim()) wroteUnder(box, ask)
  backToComposer(model, taskId, tabId, [{ text }], { after: true })
}

export async function cancelFollowUp(
  model: AppModel,
  taskId: string,
  tabId: string,
  id: string,
  hide = true,
  edited?: { readonly text: string; readonly ask?: string },
): Promise<boolean> {
  if (hide) hideQueued(id)
  const key = liveKey(taskId, tabId)
  const args = { id, taskId, tabId, followUp: true }
  type Reply = { cancelled?: boolean; reason?: string }
  const asked = edited
    ? /* act-ok: 3 the edited row waits on the reply */
      takeBack<Reply>(model, "queue.cancel", args, queuedIn(taskId, tabId, edited))
    : /* act-ok: 1 follow-up leaves at once */
      model.client.request<Reply>("queue.cancel", args)
  const reply = await asked.catch((err) => {
    toast(requestErrorText(err), "error")
    if (hide) unhideQueued(id)
    return null
  })
  if (reply?.cancelled === true || reply?.reason === "not-found") {
    if (reply.reason === "not-found" && !hide) toast(t("chatbar.queueGone"), "error")
    hideQueued(id)
    dropFollowUp(key, id)
    return reply.cancelled === true
  }
  if (hide) unhideQueued(id)
  if (reply) toast(t(reply.reason === "sending" ? "chatbar.queuePasting" : "chatbar.queueGone"), "error")
  return false
}

export async function sendFollowUpNow(model: AppModel, taskId: string, tabId: string, id: string): Promise<void> {
  markSendingNow(id)
  const reply = await model.client
    /* act-ok: 3 send-now waits on interrupt */
    .request<{ sending?: boolean; reason?: string }>("tab.interrupt", { taskId, tabId, followUp: id })
    .catch((err) => {
      clearSendingNow(id)
      throw err
    })
  if (reply?.sending === false) {
    clearSendingNow(id)
    throw new Error(t(reply.reason === "sending" ? "chatbar.queuePasting" : "chatbar.queueGone"))
  }
}
