import { stat } from "node:fs/promises"
import { readHeadSha, resolveGitDirs } from "@sma1lboy/rove-daemon/daemon/worktree/worktree-probe.ts"
import type { ExecHost, ExecResult } from "../exec/exec-host.ts"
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
  readonly env?: Readonly<Record<string, string>>
}

const PLAIN_DIFFS = [
  "color.diff=false",
  "diff.mnemonicPrefix=false",
  "diff.noprefix=false",
  "diff.srcPrefix=a/",
  "diff.dstPrefix=b/",
].flatMap((setting) => ["-c", setting])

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
    const argv = ["git", ...(args.includes("diff") ? PLAIN_DIFFS : []), ...args]
    recordSpawn("worktree.content", argv, worktreePath)
    result = await exec.run(argv, {
      cwd: worktreePath,
      env: { ...options.env, ...READ_ONLY_GIT_ENV },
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
  const silent = result.exitCode === -1 && !result.stderr && !signal?.aborted
  if (silent && !exec.isRemote && (await folderIsGone(worktreePath)))
    return { stdout: "", stderr: `the folder ${worktreePath} does not exist`, status: -1 }
  return {
    stdout: result.stdout,
    stderr: result.stderr,
    status: result.exitCode,
  }
}

export const folderIsGone = (path: string): Promise<boolean> =>
  stat(path).then(
    () => false,
    (err: NodeJS.ErrnoException) => err.code === "ENOENT",
  )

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
  return (await worktreeFileSizes(worktreePath, [relPath], deps))[0] ?? null
}

const SIZES_PER_RUN = 200

async function farFileSizes(exec: ExecHost, paths: readonly string[]): Promise<Map<string, number>> {
  const sizes = new Map<string, number>()
  for (let at = 0; at < paths.length; at += SIZES_PER_RUN) {
    const result = await exec.run(["wc", "-c", ...paths.slice(at, at + SIZES_PER_RUN)]).catch(() => null)
    for (const line of result?.stdout.split("\n") ?? []) {
      const row = /^\s*(\d+) (.+)$/.exec(line)
      if (row) sizes.set(row[2] as string, Number(row[1]))
    }
  }
  return sizes
}

export async function worktreeFileSizes(
  worktreePath: string,
  relPaths: readonly string[],
  deps: WorktreeContentDeps = {},
): Promise<(number | null)[]> {
  const exec = (deps.execForPath ?? execHostForWorktreePath)(worktreePath)
  const paths = relPaths.map((path) => worktreeFilePath(worktreePath, path))
  if (exec.isRemote) {
    const sizes = await farFileSizes(
      exec,
      paths.filter((path) => path !== null),
    )
    return paths.map((path) => (path === null ? null : (sizes.get(path) ?? null)))
  }
  return Promise.all(
    paths.map((path) =>
      path === null
        ? null
        : stat(path).then(
            (found) => (found.isFile() ? found.size : null),
            () => null,
          ),
    ),
  )
}

export async function readWorktreeFile(
  worktreePath: string,
  relPath: string,
  maxBytes: number,
  deps: WorktreeContentDeps = {},
): Promise<string | null> {
  const path = worktreeFilePath(worktreePath, relPath)
  if (!path) return null
  const exec = (deps.execForPath ?? execHostForWorktreePath)(worktreePath)
  try {
    return await exec.readFile(path, maxBytes)
  } catch {
    return null
  }
}
