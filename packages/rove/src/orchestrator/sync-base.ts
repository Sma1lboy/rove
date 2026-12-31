import { readOnlyGitProcessEnv } from "@sma1lboy/rove-core/lib/node/process/git-env.ts"
import { spawnCapture } from "@sma1lboy/rove-core/lib/node/process/poll-scheduling.ts"
import { parseDirtyPaths } from "@sma1lboy/rove-core/orchestrator/dirty-paths.ts"

export const SYNC_TIMEOUT_MS = 60_000

export interface SyncBaseResult {
  readonly baseRef: string
  readonly alreadyCurrent: boolean
}

export const SYNC_CONFLICT = "SYNC_CONFLICT"
export const SYNC_DIRTY = "SYNC_WORKTREE_DIRTY"

async function git(cwd: string, args: readonly string[], signal: AbortSignal, write = false) {
  return spawnCapture("git", args, { cwd, env: write ? process.env : readOnlyGitProcessEnv(), signal })
}

export function parseConflictedPaths(stdout: string): string[] {
  return stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
}

export async function syncWorktreeWithBase(
  worktreePath: string,
  baseRef: string,
  signal: AbortSignal,
): Promise<SyncBaseResult> {
  const status = await git(worktreePath, ["status", "--porcelain=v1", "--untracked-files=normal"], signal)
  if (status.status !== 0) throw new Error("git status failed")
  const dirty = parseDirtyPaths(status.stdout)
  if (dirty.length > 0) throw new Error(`${SYNC_DIRTY}: ${dirty.join(", ")}`)

  const before = await git(worktreePath, ["rev-parse", "HEAD"], signal)
  const merge = await git(worktreePath, ["merge", "--no-edit", baseRef], signal, true)
  if (merge.status !== 0) {
    const conflicted = await git(worktreePath, ["diff", "--name-only", "--diff-filter=U"], signal)
    const paths = parseConflictedPaths(conflicted.stdout)
    if (paths.length > 0) throw new Error(`${SYNC_CONFLICT}: ${paths.join(", ")}`)
    const detail = merge.stderr?.trim()
    throw new Error(detail ? `git merge ${baseRef} failed — ${detail}` : `git merge ${baseRef} failed`)
  }
  const after = await git(worktreePath, ["rev-parse", "HEAD"], signal)
  return { baseRef, alreadyCurrent: before.status === 0 && before.stdout.trim() === after.stdout.trim() }
}
