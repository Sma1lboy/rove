import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { askAgent } from "../new-session/engine-prefill.ts"
import { archiveFlow, fixChecksFlow, landFlow } from "../sessions/task-flows.tsx"
import { tc } from "../shell/tui-copy.ts"
import { type PrAction, prActions } from "./pr-strip.ts"

const label: Record<PrAction, () => string> = {
  commit: () => t("files.stripCommit"),
  createPR: () => t("files.stripCreate"),
  conflicts: () => t("files.stripConflicts"),
  fixCI: () => tc("tasks", "menu.fixChecks"),
  comments: () => t("files.stripComments"),
  land: () => t("menu.land"),
  archive: () => t("files.stripArchive"),
}

function act(model: AppModel, task: TaskRow, action: PrAction): Promise<void> {
  if (action === "archive") return archiveFlow(model, task)
  if (action === "land") return landFlow(model, task)
  if (action === "fixCI") return fixChecksFlow(model, task.id)
  return askAgent(model, task.id, action)
}

export function PrStrip({ model, task }: { model: AppModel; task: TaskRow }) {
  const [busyAction, setBusyAction] = useState<PrAction | null>(null)
  const actions = prActions(task)
  if (actions.length === 0) return null
  const run = (action: PrAction) => {
    if (busyAction !== null) return
    setBusyAction(action)
    void act(model, task, action).finally(() => setBusyAction((cur) => (cur === action ? null : cur)))
  }
  return (
    <div className="flex flex-wrap justify-end gap-1.5 px-2 pb-2 font-sans text-meta whitespace-nowrap">
      {actions.map((action) => (
        <Button key={action} size="sm" className="min-h-7" disabled={busyAction !== null} onClick={() => run(action)}>
          {label[action]()}
        </Button>
      ))}
    </div>
  )
}
