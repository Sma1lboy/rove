import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../../i18n/index.ts"
import { archiveRisk } from "./archive-plan.ts"

export function ArchiveFlags({ task, why, settled }: { task: TaskRow; why: string | undefined; settled: boolean }) {
  const risk = archiveRisk(task)
  const merged = task.pr?.lifecycle === "merged"
  const ready = settled && !why
  return (
    <span className="flex flex-wrap gap-x-2 text-meta">
      {merged && (
        <span className={ready ? "text-success" : "text-muted-foreground"}>
          {t(ready ? "menu.archiveReady" : "menu.archiveMerged")}
        </span>
      )}
      {risk && <span className={task.changes && "added" in task.changes ? "text-warning" : "text-subtle"}>{risk}</span>}
      {why && <span className="text-muted-foreground">{why}</span>}
    </span>
  )
}
