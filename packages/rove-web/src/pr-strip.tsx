import type { TaskRow } from "rove-bridge/protocol"
import { prefillEngine } from "./engine-prefill.ts"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { type PrAction, type PrPromptKind, prActions } from "./pr-strip.ts"
import { archiveFlow } from "./task-flows.tsx"
import { toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"

async function prefill(model: AppModel, task: TaskRow, kind: PrPromptKind): Promise<void> {
  try {
    const res = await model.client.request<{
      outcome: "ok" | "none" | "unavailable"
      prompt?: string
      detail?: string
    }>("task.prompt", { taskId: task.id, kind })
    if (res.outcome === "unavailable") toast(t("files.stripUnavailable", { detail: res.detail ?? "" }), "error")
    else if (res.outcome === "none" || !res.prompt) toast(t("files.stripNothing"), "error")
    else await prefillEngine(model, task.id, res.prompt)
  } catch (err) {
    toast(err instanceof Error ? err.message : String(err), "error")
  }
}

const LABEL: Record<PrAction, string> = {
  commit: "files.stripCommit",
  createPR: "files.stripCreate",
  conflicts: "files.stripConflicts",
  fixCI: "files.stripFixCi",
  comments: "files.stripComments",
  archive: "files.stripArchive",
}

export function PrStrip({ model, task }: { model: AppModel; task: TaskRow }) {
  const actions = prActions(task)
  if (actions.length === 0) return null
  return (
    <div className="flex flex-wrap justify-end gap-1.5 px-2 pb-2 font-mono text-meta whitespace-nowrap">
      {actions.map((action) => (
        <Button
          key={action}
          variant="compact"
          className="min-h-7"
          onClick={() => (action === "archive" ? void archiveFlow(model, task) : void prefill(model, task, action))}
        >
          {t(LABEL[action])}
        </Button>
      ))}
    </div>
  )
}
