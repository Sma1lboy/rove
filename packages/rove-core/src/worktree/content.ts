import { readHeadSha, resolveGitDirs } from "@sma1lboy/rove-daemon/daemon/worktree/worktree-probe.ts"
import type { ExecResult } from "../exec/exec-host.ts"
import { execHostForWorktreePath } from "../exec/resolve.ts"
import { READ_ONLY_GIT_ENV } from "../lib/node/process/git-env.ts"
import { recordSpawn } from "../lib/node/process/spawn-profile.ts"
import { errorMessage } from "../lib/pure/error-message"

export interface WorktreeGitResult {
  readonly stdout: string
  readonly stderr: string
  readonly status: number | null
}

export interface WorktreeContentDeps {
  readonly execForPath?: typeof execHostForWorktreePath
}

export interface RunWorktreeGitOptions extends WorktreeContentDeps {
  readonly timeoutMs?: number
  readonly signal?: AbortSignal
}

export async function runWorktreeGit(
  worktreePath: string,
  args: readonly string[],
  options: RunWorktreeGitOptions = {},
): Promise<WorktreeGitResult> {
  if (!worktreePath) {
    return { stdout: "", stderr: "worktreePath is required", status: -1 }
  }
  const exec = (options.execForPath ?? execHostForWorktreePath)(worktreePath)
  const controller = options.timeoutMs && options.timeoutMs > 0 ? new AbortController() : null
  let timedOut = false
  const timer = controller
    ? setTimeout(() => {
        timedOut = true
        controller.abort()
      }, options.timeoutMs)
    : null
  const signal =
    controller && options.signal
      ? AbortSignal.any([controller.signal, options.signal])
      : (controller?.signal ?? options.signal)
  let result: ExecResult
  try {
    recordSpawn("worktree.content", ["git", ...args], worktreePath)
    result = await exec.run(["git", ...args], {
      cwd: worktreePath,
      env: READ_ONLY_GIT_ENV,
      signal,
    })
  } catch (err) {
    if (timer) clearTimeout(timer)
    return { stdout: "", stderr: errorMessage(err), status: -1 }
  }
  if (timer) clearTimeout(timer)
  if (timedOut && result.exitCode === -1 && !result.stderr) {
    return {
      stdout: result.stdout,
      stderr: `git ${args.join(" ")} timed out after ${options.timeoutMs}ms`,
      status: -1,
    }
  }
  return {
    stdout: result.stdout,
    stderr: result.stderr,
    status: result.exitCode,
  }
}

export function readLocalWorktreeHead(worktreePath: string, deps: WorktreeContentDeps = {}): string | null {
  if (!worktreePath || (deps.execForPath ?? execHostForWorktreePath)(worktreePath).isRemote) return null
  try {
    const dirs = resolveGitDirs(worktreePath)
    return dirs ? readHeadSha(dirs) : null
  } catch {
    return null
  }
}

export function worktreeFilePath(worktreePath: string, relPath: string): string | null {
  if (!worktreePath || !relPath) return null
  if (/^[/\\]/.test(relPath) || /^[a-zA-Z]:[/\\]/.test(relPath)) return null
  if (relPath.split(/[/\\]/).some((part) => part === "..")) return null
  const parts = relPath.split("/")
  return `${worktreePath.replace(/\/+$/, "")}/${parts.filter(Boolean).join("/")}`
}

export async function worktreeFileSize(
  worktreePath: string,
  relPath: string,
  deps: WorktreeContentDeps = {},
): Promise<number | null> {
  const path = worktreeFilePath(worktreePath, relPath)
  if (!path) return null
  const exec = (deps.execForPath ?? execHostForWorktreePath)(worktreePath)
  try {
    const res = await exec.run(["wc", "-c", path])
    if (res.exitCode !== 0) return null
    const n = Number.parseInt(res.stdout.trim().split(/\s+/)[0] ?? "", 10)
    return Number.isFinite(n) ? n : null
  } catch {
    return null
  }
}

export async function readWorktreeFile(
  worktreePath: string,
  relPath: string,
  deps: WorktreeContentDeps = {},
): Promise<string | null> {
  const path = worktreeFilePath(worktreePath, relPath)
  if (!path) return null
  const exec = (deps.execForPath ?? execHostForWorktreePath)(worktreePath)
  try {
    return await exec.readFile(path)
  } catch {
    return null
  }
}
