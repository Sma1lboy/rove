import type { TaskRow } from "rove-bridge/protocol"

export type PrAction = "commit" | "createPR" | "conflicts" | "fixCI" | "comments" | "archive"

export type PrPromptKind = Exclude<PrAction, "archive">

function dirty(task: TaskRow): boolean {
  const own = task.kind === "task" && !task.noWorktree && !task.machine && !task.archived
  const changes = task.changes
  return own && !!changes && "added" in changes && changes.added + changes.deleted > 0
}

export function prActions(task: TaskRow): readonly PrAction[] {
  return [...(dirty(task) ? (["commit"] as const) : []), ...prStateActions(task)]
}

function prStateActions(task: TaskRow): readonly PrAction[] {
  const pr = task.pr
  if (!pr) {
    const own = task.kind === "task" && !task.noWorktree && !task.machine && !task.archived
    return own && !task.sessionPrs?.length ? ["createPR"] : []
  }
  if (pr.lifecycle === "merged") return task.archived ? [] : ["archive"]
  if (pr.lifecycle !== "open" && pr.lifecycle !== "ready_to_merge") return []
  const out: PrAction[] = []
  if ((pr.mergeable ?? "").toUpperCase() === "CONFLICTING" || task.prChip === "conflict") out.push("conflicts")
  if (pr.checkState === "failing") out.push("fixCI")
  if ((pr.reviewDecision ?? "").toUpperCase() === "CHANGES_REQUESTED") out.push("comments")
  return out
}
