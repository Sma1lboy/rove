import { prChip } from "@sma1lboy/rove-client/sidebar/row-chips.ts"
import { TASK_STATUSES, type Task } from "@sma1lboy/rove-core/types/task.ts"
import { pad } from "./golden-file"
import { task } from "./sidebar-state-matrix"

export function prChipBlock(): string[] {
  const checks = [undefined, "none", "unknown", "passing", "failing", "pending"] as const
  const mergeables = [undefined, "MERGEABLE", "CONFLICTING", "UNKNOWN", "conflicting"] as const
  const lines: string[] = []
  for (const checkState of checks) {
    for (const mergeable of mergeables) {
      for (const lastError of [undefined, "gh: could not resolve host"]) {
        const subject = task({
          prStatus:
            checkState === undefined
              ? undefined
              : ({
                  checkState,
                  ...(mergeable ? { mergeable } : {}),
                  ...(lastError ? { lastError } : {}),
                } as Task["prStatus"]),
        })
        const chip = prChip(subject)
        lines.push(
          `${pad(`checkState=${checkState ?? "<no prStatus>"}`, 24)} ${pad(`mergeable=${mergeable ?? "<absent>"}`, 24)} ${pad(`stale=${lastError ? "1" : "0"}`, 8)} chip=${chip ? `${chip.kind} (${chip.tone})` : "<none>"}`,
        )
      }
    }
  }
  return lines
}

export function statusChipBlock(): string[] {
  return TASK_STATUSES.map((status) => {
    const chip = prChip(task({ status, prStatus: { checkState: "passing" } as Task["prStatus"] }))
    return `${pad(`status=${status}`, 28)} chip=${chip ? `${chip.kind} (${chip.tone})` : "<none>"}`
  })
}
