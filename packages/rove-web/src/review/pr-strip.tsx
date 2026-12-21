import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { prefillEngine } from "../new-session/engine-prefill.ts"
import { archiveFlow } from "../sessions/task-flows.tsx"
import { toast } from "../ui.ts"
import { type PrAction, type PrPromptKind, prActions } from "./pr-strip.ts"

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
  const [busyAction, setBusyAction] = useState<PrAction | null>(null)
  const actions = prActions(task)
  if (actions.length === 0) return null
  const run = (action: PrAction) => {
    if (busyAction !== null) return
    setBusyAction(action)
    const op = action === "archive" ? archiveFlow(model, task) : prefill(model, task, action)
    void op.finally(() => setBusyAction((cur) => (cur === action ? null : cur)))
  }
  return (
    <div className="flex flex-wrap justify-end gap-1.5 px-2 pb-2 font-sans text-meta whitespace-nowrap">
      {actions.map((action) => (
        <Button key={action} size="sm" className="min-h-7" disabled={busyAction !== null} onClick={() => run(action)}>
          {t(LABEL[action])}
        </Button>
      ))}
    </div>
  )
}
