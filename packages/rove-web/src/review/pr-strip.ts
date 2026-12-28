import { nothingSinceMerge } from "@sma1lboy/rove-core/lib/pure/pr/pr-settled.ts"
import type { TaskRow, TaskRowPr } from "rove-bridge/protocol"
import { codeAway, hasNoRepo, ownsCode } from "./code-home.ts"

export type PrAction =
  | "commit"
  | "createPR"
  | "conflicts"
  | "fixCI"
  | "comments"
  | "behind"
  | "land"
  | "merge"
  | "archive"

const ownsWorktree = (task: TaskRow): boolean => ownsCode(task) && !task.noWorktree && !codeAway(task) && !task.archived

export function changedFiles(task: TaskRow): number {
  const changes = task.changes
  return changes && "added" in changes ? changes.added + changes.deleted : 0
}

function dirty(task: TaskRow): boolean {
  return ownsWorktree(task) && changedFiles(task) > 0
}

function ahead(task: TaskRow): boolean {
  return !!task.changes && "added" in task.changes && (task.changes.ahead ?? 0) > 0
}

export function headDiffers(task: TaskRow): boolean {
  const head = task.changes && "added" in task.changes ? task.changes.head : undefined
  return !!head && !!task.pr?.headSha && head !== task.pr.headSha
}

export function prSettled(task: TaskRow, rows: readonly TaskRow[]): boolean {
  const changes = task.changes && "added" in task.changes ? task.changes : null
  const there = rows.filter((row) => row.machine?.id === task.machine?.id)
  return !task.extraRepoCount && nothingSinceMerge(task.pr, changes, task.repo, there)
}

export const asksForPr = (task: TaskRow): boolean =>
  !task.pr && ownsWorktree(task) && !hasNoRepo(task) && !task.sessionPrs?.length

export function prActions(task: TaskRow, prRead = true): readonly PrAction[] {
  if (codeAway(task)) return []
  return [...(dirty(task) ? (["commit"] as const) : []), ...prStateActions(task, prRead)]
}

function canMerge(task: TaskRow, pr: TaskRowPr): boolean {
  if (task.archived || task.prChipStale || !pr.url || !pr.headSha) return false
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
  if (out.length > 0 || task.archived) return out
  if ((pr.mergeState ?? "").toUpperCase() === "BEHIND") return ["behind"]
  return canMerge(task, pr) ? ["merge"] : []
}

export type PrWait =
  | "stale"
  | "draft"
  | "behind"
  | "pending"
  | "review"
  | "noChecks"
  | "unstable"
  | "blocked"
  | "unknown"

export function prWait(task: TaskRow): PrWait | null {
  const pr = task.pr
  if (!pr || task.archived || codeAway(task) || (pr.lifecycle !== "open" && pr.lifecycle !== "ready_to_merge"))
    return null
  const actions = prStateActions(task, true)
  if (actions.length > 0) return actions[0] === "behind" ? "behind" : null
  if (task.prChipStale) return "stale"
  const state = (pr.mergeState ?? "").toUpperCase()
  if (state === "DRAFT") return "draft"
  if (pr.checkState === "pending") return "pending"
  if ((pr.reviewDecision ?? "").toUpperCase() === "REVIEW_REQUIRED") return "review"
  if (state === "BLOCKED") return "blocked"
  if (pr.checkState === "none") return "noChecks"
  if (state === "UNSTABLE") return "unstable"
  return "unknown"
}

export function workToReview(task: TaskRow, rows: readonly TaskRow[]): boolean {
  return ownsWorktree(task) && (dirty(task) || ahead(task)) && !prSettled(task, rows)
}
