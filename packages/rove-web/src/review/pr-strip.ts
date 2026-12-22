import type { TaskRow, TaskRowPr } from "rove-bridge/protocol"

export type PrAction = "commit" | "createPR" | "conflicts" | "fixCI" | "comments" | "land" | "merge" | "archive"

const ownsWorktree = (task: TaskRow): boolean =>
  task.kind === "task" && !task.noWorktree && !task.machine && !task.archived

function dirty(task: TaskRow): boolean {
  const changes = task.changes
  return ownsWorktree(task) && !!changes && "added" in changes && changes.added + changes.deleted > 0
}

function ahead(task: TaskRow): boolean {
  return !!task.changes && "added" in task.changes && (task.changes.ahead ?? 0) > 0
}

export function headDiffers(task: TaskRow): boolean {
  const head = task.changes && "added" in task.changes ? task.changes.head : undefined
  return !!head && !!task.pr?.headSha && head !== task.pr.headSha
}

export function prSettled(task: TaskRow, rows: readonly TaskRow[]): boolean {
  const changes = task.changes
  if (task.pr?.lifecycle !== "merged" || !task.pr.headSha || task.extraRepoCount) return false
  if (!changes || !("added" in changes) || changes.added + changes.deleted > 0) return false
  const base = task.pr.baseRef
  return (
    changes.head === task.pr.headSha &&
    !rows.some((row) => row.kind === "task" && row.repo === task.repo && row.branch === base)
  )
}

export const asksForPr = (task: TaskRow): boolean => !task.pr && ownsWorktree(task) && !task.sessionPrs?.length

export function prActions(task: TaskRow, prRead = true): readonly PrAction[] {
  return [...(dirty(task) ? (["commit"] as const) : []), ...prStateActions(task, prRead)]
}

function canMerge(task: TaskRow, pr: TaskRowPr): boolean {
  if (task.machine || task.archived || task.prChipStale || !pr.url || !pr.headSha) return false
  return pr.checkState === "passing" && pr.mergeState === "CLEAN"
}

function prStateActions(task: TaskRow, prRead: boolean): readonly PrAction[] {
  const pr = task.pr
  if (!pr) {
    if (!asksForPr(task) || !prRead) return []
    return ahead(task) ? ["createPR", "land"] : ["createPR"]
  }
  if (pr.lifecycle === "merged") return task.archived ? [] : ["archive"]
  if (pr.lifecycle !== "open" && pr.lifecycle !== "ready_to_merge") return []
  const out: PrAction[] = []
  if ((pr.mergeable ?? "").toUpperCase() === "CONFLICTING" || task.prChip === "conflict") out.push("conflicts")
  if (pr.checkState === "failing") out.push("fixCI")
  if ((pr.reviewDecision ?? "").toUpperCase() === "CHANGES_REQUESTED") out.push("comments")
  if (out.length === 0 && canMerge(task, pr)) out.push("merge")
  return out
}
