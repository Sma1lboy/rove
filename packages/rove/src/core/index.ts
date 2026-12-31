import { homedir } from "node:os"
import { Orchestrator } from "@sma1lboy/rove-core/orchestrator/core.ts"
import { TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import { isHomeDir } from "@sma1lboy/rove-core/state/repos/project-eligibility.ts"
import { backfillSavedReposFromProjects, removeSavedRepo, storedRepos } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { readRoveHomeDirEnv } from "@sma1lboy/rove-daemon/compat-env.ts"
import { teardownScope } from "@sma1lboy/rove-daemon/daemon/pty/pty-alias.ts"
import {
  auditDeletionBranchKept,
  auditDeletionResidue,
  auditDeletionSalvaged,
  auditWorkLost,
} from "@sma1lboy/rove-daemon/daemon/tasks/task-deletion-audit.ts"
import { tearDownTaskSessionAdapter } from "./daemon-session-adapter.ts"

export interface RoveCoreOptions {
  readonly homeDir?: string
}

export interface RoveCore {
  readonly homeDir: string
  readonly orchestrator: Orchestrator
  readonly store: TaskIndexStore
  readonly worktrees: GitWorktreeManager
  close(): Promise<void>
}

export async function createRoveCore(options: RoveCoreOptions = {}): Promise<RoveCore> {
  const homeDir = options.homeDir ?? readRoveHomeDirEnv() ?? homedir()
  const store = new TaskIndexStore({ homeDir })
  await store.load()
  const worktrees = new GitWorktreeManager()
  const orchestrator = new Orchestrator({
    store,
    worktrees,
    onSalvage: (taskId, salvage, repo) =>
      auditDeletionSalvaged(String(taskId), salvage.ref, salvage.commit, repo, salvage.uncaptured),
    onWorktreeResidue: (taskId, residue) => auditDeletionResidue(String(taskId), residue.path, residue.reason),
    onBranchKept: (taskId, kept) => auditDeletionBranchKept(String(taskId), kept.branch, kept.reason),
    onLost: (taskId, lost, worktreePath) => auditWorkLost(worktreePath, lost, String(taskId)),
    tearDownSession: (taskId) =>
      tearDownTaskSessionAdapter(
        String(taskId),
        teardownScope(store.list(), String(taskId), new Set([String(taskId)])),
      ),
  })

  const backfilled = backfillSavedReposFromProjects(
    store
      .list()
      .filter((task) => task.fromProjectRow)
      .map((task) => task.repo),
  )
  if (backfilled.length > 0) {
    console.error(`[rove] added ${backfilled.length} existing project(s) to the new-task picker`)
  }

  for (const repo of storedRepos().filter(isHomeDir)) {
    removeSavedRepo(repo)
    console.error(`[rove] removed the home directory ${repo} from saved projects`)
  }

  return {
    homeDir,
    orchestrator,
    store,
    worktrees,
    async close() {
      orchestrator.dispose()
    },
  }
}
