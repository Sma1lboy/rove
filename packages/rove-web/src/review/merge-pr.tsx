import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import { everyRow } from "../lib/every-row.ts"
import type { AppModel } from "../model.ts"
import { projectNamer } from "../rail/project-namer.ts"
import { archiveFlow } from "../sessions/archive/archive-flow.tsx"
import { dialog, toast } from "../ui.ts"
import { ConfirmDialog } from "../ui/controls/dialogs.tsx"
import { codeHost } from "./code-home.ts"
import { headDiffers } from "./pr-strip.ts"

type MergeReply =
  | { readonly outcome: "merged" | "queued" | "moved" | "notReady" }
  | { readonly outcome: "failed"; readonly detail: string }

export function mergePrFlow(model: AppModel, task: TaskRow): void {
  const pr = task.pr
  if (!pr?.url || !pr.headSha) return
  const { url, headSha } = pr
  const host = codeHost(task)
  const params = { number: pr.number ?? "?", base: pr.baseRef ?? "?" }
  const dirty = !!task.changes && "added" in task.changes && task.changes.added + task.changes.deleted > 0
  const box = (
    <ConfirmDialog
      title={t("mergePr.title", params)}
      body={[
        t("mergePr.body", { ...params, head: headSha.slice(0, 8) }),
        ...(host ? [t("mergePr.there", { host, repo: projectNamer(everyRow(model))(task) })] : []),
        ...(dirty || headDiffers(task) ? [t("mergePr.localWork")] : []),
      ].join("\n\n")}
      confirmLabel={t("mergePr.button")}
      tone="primary"
      onConfirm={async () => {
        let text: string | null = null
        try {
          const res = await model.client.request<MergeReply>("pr.merge", { taskId: task.id, url, headSha })
          if (res.outcome === "failed") text = t("mergePr.failed", { ...params, detail: res.detail })
          else if (res.outcome === "moved" || res.outcome === "notReady")
            toast(t(`mergePr.${res.outcome}`, params), "error")
          else if (res.outcome === "queued") toast(t("mergePr.queued", params))
          else
            toast(t("mergePr.merged", params), "info", {
              label: t("files.stripArchive"),
              run: () => void archiveFlow(model, task),
              taskId: task.id,
            })
        } catch (err) {
          text = t("mergePr.failed", { ...params, detail: errorText(err) })
        }
        if (text === null) return
        if (dialog.get() !== box) toast(text, "error")
        throw new Error(text)
      }}
    />
  )
  dialog.set(box)
}
