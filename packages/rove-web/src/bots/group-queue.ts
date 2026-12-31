import type { GroupQueued, GroupThread } from "@sma1lboy/rove-core/bots/group.ts"
import { t } from "../i18n/index.ts"
import { ahead } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { toast } from "../ui.ts"
import { queuedInGroup, takeBack } from "../unsent/take-back.ts"

export async function cancelQueued(model: AppModel, id: string, item: GroupQueued, edits = false): Promise<boolean> {
  const args = { id, queued: item.id }
  try {
    await ahead(
      model,
      "bots.groupRead",
      { id },
      (now: GroupThread) => ({
        ...now,
        ...(now.queue && { queue: now.queue.filter((q) => q.id !== item.id) }),
      }),
      () =>
        edits
          ? takeBack(model, "bots.groupCancel", args, queuedInGroup(id, item))
          : model.client.request("bots.groupCancel", args),
    )
    return true
  } catch (err) {
    const sent = err instanceof Error && /Already sent/.test(err.message)
    toast(t(sent ? "bots.queueGone" : "bots.queueCancelFailed"), "error")
    return false
  }
}

export async function resumeQueue(model: AppModel, id: string): Promise<void> {
  try {
    // act-ok: 3 恢复排队的链接等待时变三个点
    await model.client.request("bots.groupResume", { id })
  } catch (err) {
    toast(t("bots.queueResumeFailed"), "error")
    throw err
  }
}
