import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { navRowClass } from "@sma1lboy/rove-ui/nav-row.tsx"
import { useRef } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../../i18n/index.ts"
import { everyRow } from "../../lib/every-row.ts"
import { subtree } from "../../lib/optimistic.ts"
import type { AppModel } from "../../model.ts"
import { railPickBar } from "../../ui/rail/rail.ts"
import { archiveLabel, archiveMany } from "./archive-flow.tsx"
import { archiveRisk } from "./archive-plan.ts"

export function ArchiveButton({
  model,
  picked,
  clear,
}: { model: AppModel; picked: ReadonlySet<string>; clear: () => void }) {
  const open = picked.size > 0
  const lastCount = useRef(0)
  if (open) {
    const rows = everyRow(model)
    lastCount.current = new Set([...picked].flatMap((id) => [...subtree(rows, id)])).size
  }
  return (
    <div className={railPickBar(open)} inert={!open} aria-hidden={!open}>
      <Button
        variant="row"
        className={`rail-nav-row ${navRowClass(false)}`}
        onClick={() => {
          const tasks = everyRow(model).filter((task) => picked.has(task.id))
          void archiveMany(model, tasks, clear)
        }}
      >
        <Icon name="archive" size="md" className="mr-2" />
        <span>{archiveLabel(lastCount.current)}</span>
      </Button>
    </div>
  )
}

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
