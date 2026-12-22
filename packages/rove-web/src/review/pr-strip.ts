import type { TaskRow } from "rove-bridge/protocol"

export type PrAction = "commit" | "createPR" | "conflicts" | "fixCI" | "comments" | "land" | "archive"

const ownsWorktree = (task: TaskRow): boolean =>
  task.kind === "task" && !task.noWorktree && !task.machine && !task.archived

function dirty(task: TaskRow): boolean {
  const changes = task.changes
  return ownsWorktree(task) && !!changes && "added" in changes && changes.added + changes.deleted > 0
}

function ahead(task: TaskRow): boolean {
  return !!task.changes && "added" in task.changes && (task.changes.ahead ?? 0) > 0
}

export function prActions(task: TaskRow): readonly PrAction[] {
  return [...(dirty(task) ? (["commit"] as const) : []), ...prStateActions(task)]
}

function prStateActions(task: TaskRow): readonly PrAction[] {
  const pr = task.pr
  if (!pr) {
    if (!ownsWorktree(task) || task.sessionPrs?.length) return []
    return ahead(task) ? ["createPR", "land"] : ["createPR"]
  }
  if (pr.lifecycle === "merged") return task.archived ? [] : ["archive"]
  if (pr.lifecycle !== "open" && pr.lifecycle !== "ready_to_merge") return []
  const out: PrAction[] = []
  if ((pr.mergeable ?? "").toUpperCase() === "CONFLICTING" || task.prChip === "conflict") out.push("conflicts")
  if (pr.checkState === "failing") out.push("fixCI")
  if ((pr.reviewDecision ?? "").toUpperCase() === "CHANGES_REQUESTED") out.push("comments")
  return out
}
