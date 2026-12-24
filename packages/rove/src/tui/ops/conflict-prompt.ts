import { existsSync, readFileSync, statSync } from "node:fs"
import { isAbsolute, join, resolve } from "node:path"
import { execHostForWorktreePath } from "@sma1lboy/rove-core/exec/resolve.ts"
import { spawnCapture } from "@sma1lboy/rove-core/lib/node/process/background-poll.ts"
import { readOnlyGitProcessEnv } from "@sma1lboy/rove-core/lib/node/process/git-env.ts"
import { recordSpawn } from "@sma1lboy/rove-core/lib/node/process/spawn-profile.ts"

export type PausedGitOperation = "merge" | "rebase" | "cherry-pick" | "revert"

const GIT_TIMEOUT_MS = 10_000

function gitDirOf(worktree: string): string | null {
  const dotGit = join(worktree, ".git")
  try {
    if (statSync(dotGit).isDirectory()) return dotGit
    const match = /^gitdir:\s*(.+)$/m.exec(readFileSync(dotGit, "utf8"))
    if (!match?.[1]) return null
    const dir = match[1].trim()
    return isAbsolute(dir) ? dir : resolve(worktree, dir)
  } catch {
    return null
  }
}

export function pausedGitOperation(worktree: string): PausedGitOperation | null {
  if (worktree === "" || execHostForWorktreePath(worktree).isRemote) return null
  const gitDir = gitDirOf(worktree)
  if (!gitDir) return null
  const has = (name: string) => existsSync(join(gitDir, name))
  if (has("rebase-merge") || (has("rebase-apply") && !has("rebase-apply/applying"))) return "rebase"
  if (has("CHERRY_PICK_HEAD")) return "cherry-pick"
  if (has("REVERT_HEAD")) return "revert"
  if (has("MERGE_HEAD")) return "merge"
  return null
}

export async function conflictedPaths(worktree: string): Promise<string[] | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), GIT_TIMEOUT_MS)
  const args = ["diff", "--name-only", "--diff-filter=U"]
  try {
    recordSpawn("tui.conflictPrompt", ["git", ...args], worktree)
    const out = await spawnCapture("git", args, {
      cwd: worktree,
      env: readOnlyGitProcessEnv(),
      signal: controller.signal,
    })
    if (controller.signal.aborted || out.status !== 0) return null
    return out.stdout
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
  } finally {
    clearTimeout(timer)
  }
}

export async function abortPausedOperation(worktree: string, operation: PausedGitOperation): Promise<string | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), GIT_TIMEOUT_MS)
  const args = [operation, "--abort"]
  try {
    recordSpawn("tui.abortOperation", ["git", ...args], worktree)
    const out = await spawnCapture("git", args, { cwd: worktree, env: process.env, signal: controller.signal })
    if (controller.signal.aborted) return `git ${operation} --abort timed out`
    if (out.status === 0) return null
    const detail = `${out.stderr}\n${out.stdout}`.split("\n").find((line) => line.trim().length > 0)
    return detail?.trim() ?? `git ${operation} --abort exited ${out.status}`
  } finally {
    clearTimeout(timer)
  }
}

export interface ConflictPromptState {
  readonly operation: PausedGitOperation
  readonly branch: string
  readonly files: readonly string[]
}

const CONTINUE_COMMAND: Record<PausedGitOperation, string> = {
  merge: "git commit --no-edit",
  rebase: "GIT_EDITOR=true git rebase --continue",
  "cherry-pick": "GIT_EDITOR=true git cherry-pick --continue",
  revert: "GIT_EDITOR=true git revert --continue",
}

function filesSentence(files: readonly string[]): string {
  if (files.length === 0)
    return "Git reports no unmerged files left, so the conflicts may already be resolved but not yet committed."
  return `The conflicted files are:\n\n${files.map((file) => `- ${file}`).join("\n")}`
}

export function buildConflictPrompt(state: ConflictPromptState): string {
  const op = state.operation
  return `A git ${op} is paused in this worktree on conflicts, and the user wants it finished.

The current branch is ${state.branch}.
${filesSentence(state.files)}

Done means the ${op} has completed with the intent of both sides kept and the project's checks still passing. \`${CONTINUE_COMMAND[op]}\` continues it without opening an editor; it may stop again on a later conflict.

A conflict that needs a decision only the user can make is theirs: ask rather than pick a side. Do not abort the ${op} or reset the branch unless the user asks.`
}
