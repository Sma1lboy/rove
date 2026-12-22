import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import type { LandOutlook } from "@sma1lboy/rove-daemon/daemon/contracts/land-contracts.ts"
import { baseRepoCtx, landGit } from "../land-preflight.ts"
import { type WorktreeExecDeps, defaultExecDeps } from "./exec-deps.ts"
import { GitWorktreeManager } from "./manager.ts"

async function mergeConflicts(
  task: Pick<Task, "repo">,
  landedOn: string,
  branch: string,
  deps: WorktreeExecDeps,
): Promise<string[]> {
  const { exec, dir } = baseRepoCtx(task.repo, deps)
  const args = ["merge-tree", "--write-tree", "--name-only", "--no-messages", landedOn, branch]
  const merged = await landGit(exec, dir, args, { readOnly: true })
  return merged.exitCode === 1 ? merged.stdout.split("\n").slice(1).filter(Boolean) : []
}

export async function landOutlook(
  task: Pick<Task, "repo" | "worktreePath">,
  pf: { readonly branch: string; readonly landedOn: string },
  shared: boolean,
  deps: WorktreeExecDeps = defaultExecDeps,
): Promise<LandOutlook> {
  const conflicts = await mergeConflicts(task, pf.landedOn, pf.branch, deps)
  if (conflicts.length > 0) return { conflicts }
  const worktree = task.worktreePath.trim()
  if (!worktree) return {}
  if (shared) return { keeps: { why: "shared" } }
  try {
    const { dirty, ignored } = await new GitWorktreeManager(deps).pendingWork(worktree)
    if (dirty.length > 0) return { keeps: { why: "uncommitted", files: dirty } }
    if (ignored === "unknown") return { keeps: { why: "ignored", files: [] } }
    return ignored.length > 0 ? { keeps: { why: "ignored", files: ignored } } : {}
  } catch {
    return {}
  }
}
