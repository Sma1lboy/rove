import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import type { TaskRow } from "rove-bridge/protocol"
import { BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { tc } from "../shell/tui-copy.ts"
import { actionDrafts, dialog, newSession, openNewSessionFrom, toast } from "../ui.ts"
import { ConfirmDialog } from "../ui/controls/dialogs.tsx"
import { type RetryBrief, retrySeed } from "./retry-seed.ts"

export async function openRetry(model: AppModel, task: TaskRow): Promise<void> {
  const saved = actionDrafts.get().find((seed) => seed.retryOf?.id === task.id)
  if (saved) return openNewSessionFrom(saved)
  openNewSessionFrom({ loadingRetry: task.id })
  const loading = newSession.get()
  try {
    const { task: brief } = await model.client.request<{ task: Omit<RetryBrief, "prompt"> & { prompt?: string } }>(
      "task.get",
      { taskId: task.id },
    )
    if (newSession.get() !== loading) return
    if (!brief.prompt) throw new Error(t("menu.retryNoPrompt"))
    openNewSessionFrom(retrySeed(task, { ...brief, prompt: brief.prompt }))
  } catch (err) {
    if (newSession.get() !== loading) return
    newSession.set(null)
    toast(errorText(err), "error")
  }
}

export function offerArchiveOriginal(model: AppModel, original: { id: string; label: string }): void {
  const run = async (force: boolean) => {
    await model.act("task.archive", { taskId: original.id, archived: true, ...(force ? { force } : {}) })
    toast(tc("tasks", "archive.done", { title: original.label }))
  }
  dialog.set(
    <ConfirmDialog
      title={t("newSession.retryArchiveTitle", { title: original.label })}
      body={t("newSession.retryArchiveBody")}
      confirmLabel={tc("tasks", "menu.archive")}
      onConfirm={() => run(false)}
      escalate={{
        when: (err) => err instanceof BridgeRequestError && err.code === "TASK_BUSY",
        label: tc("tasks", "archive.busyConfirm"),
        title: tc("tasks", "archive.busyTitle"),
        body: () => tc("tasks", "archive.busyBody", { title: original.label }),
        run: () => run(true),
      }}
    />,
  )
}
