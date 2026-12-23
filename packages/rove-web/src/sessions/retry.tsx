import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { tc } from "../shell/tui-copy.ts"
import { actionDrafts, dialog, newSession, openNewSessionFrom, toast } from "../ui.ts"
import { ConfirmDialog } from "../ui/controls/dialogs.tsx"
import { archiveFlow } from "./archive/archive-flow.tsx"
import { type RetryBrief, retrySeed } from "./retry-seed.ts"

export async function openRetry(model: AppModel, task: TaskRow): Promise<void> {
  const saved = actionDrafts.get().find((seed) => seed.retryOf?.id === task.id)
  if (saved) return openNewSessionFrom(saved)
  openNewSessionFrom({ loadingRetry: task.id })
  const loading = newSession.get()
  try {
    const { task: brief } = await model.client.request<{ task: Omit<RetryBrief, "prompt"> & { prompt?: string } }>(
      "task.get",
      { taskId: task.id, rerun: true },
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
  dialog.set(
    <ConfirmDialog
      title={t("newSession.retryArchiveTitle", { title: original.label })}
      body={t("newSession.retryArchiveBody")}
      confirmLabel={tc("tasks", "menu.archive")}
      tone="primary"
      onConfirm={() => archiveFlow(model, original)}
    />,
  )
}
