import { rollupPr } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import type { Task, TaskPRStatus } from "@sma1lboy/rove-core/types/task.ts"

export type SidebarTone = "success" | "warning" | "primary" | "textMuted" | "error"

export type PrChip = { kind: "conflict" | "failing" | "passing"; tone: SidebarTone }

function chipOf(pr: TaskPRStatus | undefined): PrChip | null {
  if (!pr) return null
  const stale = pr.lastError !== undefined
  if ((pr.mergeable ?? "").toUpperCase() === "CONFLICTING")
    return { kind: "conflict", tone: stale ? "textMuted" : "warning" }
  if (pr.checkState === "failing") return { kind: "failing", tone: stale ? "textMuted" : "error" }
  if (pr.checkState === "passing") return { kind: "passing", tone: stale ? "textMuted" : "success" }
  return null
}

export function prChip(task: Task): PrChip | null {
  return chipOf(rollupPr(task))
}

export function sidebarPrChip(task: Task): PrChip | null {
  const attached = (task.sessionPrs ?? []).flatMap((entry) => (entry.status ? [{ prStatus: entry.status }] : []))
  return chipOf(rollupPr({ prStatus: task.prStatus, extraRepos: [...(task.extraRepos ?? []), ...attached] }))
}
