import {
  type WorktreeChanges,
  parsePorcelain,
  sameWorktreeChanges,
} from "@sma1lboy/rove-client/worktree/worktree-changes.ts"
import {
  computeNextAllowedAt,
  createBackgroundPoller,
  spawnCapture,
} from "@sma1lboy/rove-core/lib/node/process/background-poll.ts"
import { readOnlyGitProcessEnv } from "@sma1lboy/rove-core/lib/node/process/git-env.ts"
import { recordSpawn } from "@sma1lboy/rove-core/lib/node/process/spawn-profile.ts"

export { shouldPoll } from "@sma1lboy/rove-core/lib/node/process/background-poll.ts"

export const POLL_TIMEOUT_MS = 4_000
export const SLOW_REPO_RETRY_MS = 60_000
export const MIN_POLL_INTERVAL_MS = 1_500

const poller = createBackgroundPoller<WorktreeChanges | null>({
  initial: null,
  equals: sameWorktreeChanges,
  timeoutMs: POLL_TIMEOUT_MS,
  slowRetryMs: SLOW_REPO_RETRY_MS,
  minIntervalMs: MIN_POLL_INTERVAL_MS,
  run: async (worktreePath, signal) => {
    recordSpawn("sidebar.worktreeChanges", ["git", "status", "--porcelain=v1"], worktreePath)
    const res = await spawnCapture("git", ["status", "--porcelain=v1"], {
      cwd: worktreePath,
      env: readOnlyGitProcessEnv(),
      signal,
    })
    if (res.status !== 0) throw new Error("git status failed")
    return parsePorcelain(res.stdout)
  },
})

export function worktreeChanges(worktreePath: string): WorktreeChanges | null {
  return poller.read(worktreePath)
}

export function nextAllowedAt(startedAt: number, finishedAt: number, timedOut: boolean): number {
  return computeNextAllowedAt(startedAt, finishedAt, timedOut, {
    slowRetryMs: SLOW_REPO_RETRY_MS,
    minIntervalMs: MIN_POLL_INTERVAL_MS,
  })
}

export function pollWorktreeChanges(worktreePath: string): void {
  poller.poll(worktreePath)
}

export function resetWorktreeChangesPoller(): void {
  poller.reset()
}
