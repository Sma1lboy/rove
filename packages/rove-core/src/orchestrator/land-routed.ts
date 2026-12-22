import { pickRepos } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import type { Task, TaskId } from "@sma1lboy/rove-core/types/task.ts"
import { canonPath } from "./core-helpers.ts"
import { landTaskAll } from "./land-multi.ts"
import { type LandResult, type LandTaskOpts, landTaskWithCleanup } from "./land.ts"
import type { GitWorktreeManager } from "./worktree/manager.ts"

export interface LandRoutedDeps {
  list(): readonly Task[]
  readonly worktrees: GitWorktreeManager
  readonly tearDownSession?: (taskId: TaskId | string) => Promise<void>
  clearWorktreePath(id: TaskId | string): Promise<void>
  clearRepoWorktreePath(id: TaskId | string, repoName: string): Promise<void>
}

export function sharesPath(tasks: readonly Task[], landed: Pick<Task, "id">, path: string): boolean {
  return tasks.some(
    (t) =>
      t.id !== landed.id &&
      ((t.worktreePath && canonPath(t.worktreePath) === canonPath(path)) || t.sharesWorkspaceOf === landed.id),
  )
}

export async function landRouted(task: Task, opts: LandTaskOpts, deps: LandRoutedDeps): Promise<LandResult> {
  pickRepos(task, opts.repo)
  const sharing = (landed: Task, path: string): boolean => sharesPath(deps.list(), landed, path)
  if (task.extraRepos?.length) {
    return landTaskAll(
      task,
      opts,
      {
        worktrees: deps.worktrees,
        tearDownSession: deps.tearDownSession,
        clearRepoWorktreePath: (tid, name) => deps.clearRepoWorktreePath(tid, name),
        sharesRepoWorktree: (landed, repo) => sharing(landed, repo.worktreePath),
      },
      opts.repo,
    )
  }
  return landTaskWithCleanup(task, opts, {
    worktrees: deps.worktrees,
    clearWorktreePath: (tid) => deps.clearWorktreePath(tid),
    tearDownSession: deps.tearDownSession,
    sharesWorktree: (landed) => sharing(landed, landed.worktreePath),
  })
}
