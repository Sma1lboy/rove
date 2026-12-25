import { spawnSync } from "node:child_process"
import { READ_ONLY_GIT_ENV } from "@sma1lboy/rove-core/lib/node/process/git-env.ts"
import { RepoHasNoCommitsError } from "../errors.ts"

export interface GitRunOpts {
  readonly cwd: string
  readonly allowFail?: boolean
  readonly env?: Readonly<Record<string, string>>
  readonly readOnly?: boolean
  readonly onStderr?: (chunk: string) => void
}

export interface GitRunResult {
  readonly stdout: string
  readonly stderr: string
  readonly exitCode: number
}

const HALF_MADE_WORKTREE = /worktrees[\\/][^\\/\n]+[\\/]commondir/
const HALF_MADE_RETRIES = 40
const HALF_MADE_WAIT_MS = 50

export async function pastHalfMadeWorktree(run: () => Promise<GitRunResult>): Promise<GitRunResult> {
  for (let left = HALF_MADE_RETRIES; ; left--) {
    const result = await run()
    if (result.exitCode === 0 || left === 0 || !HALF_MADE_WORKTREE.test(result.stderr)) return result
    await new Promise((resolve) => setTimeout(resolve, HALF_MADE_WAIT_MS))
  }
}

export class GitCommandError extends Error {
  readonly args: readonly string[]
  readonly cwd: string
  readonly exitCode: number
  readonly stdout: string
  readonly stderr: string

  constructor(args: readonly string[], cwd: string, result: GitRunResult) {
    super(
      `git ${args.join(" ")} (cwd=${cwd}) exited with code ${result.exitCode}: ${result.stderr.trim() || result.stdout.trim()}`,
    )
    this.name = "GitCommandError"
    this.args = args
    this.cwd = cwd
    this.exitCode = result.exitCode
    this.stdout = result.stdout
    this.stderr = result.stderr
  }
}

export function git(args: readonly string[], opts: GitRunOpts): GitRunResult {
  if (!opts.cwd) {
    throw new Error("git(): cwd is required; refusing to inherit from process.cwd()")
  }

  const env = { ...process.env, ...opts.env, ...(opts.readOnly ? READ_ONLY_GIT_ENV : {}) }
  const proc = spawnSync("git", [...args], {
    cwd: opts.cwd,
    env,
    encoding: "utf8",
    shell: false,
  })

  const result: GitRunResult = {
    stdout: proc.stdout ?? "",
    stderr: proc.stderr ?? "",
    exitCode: proc.status ?? -1,
  }

  if (result.exitCode !== 0 && !opts.allowFail) {
    throw new GitCommandError(args, opts.cwd, result)
  }

  return result
}

export function headCommit(cwd: string): string {
  const r = git(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"], { cwd, readOnly: true, allowFail: true })
  if (r.exitCode !== 0) throw new RepoHasNoCommitsError(cwd)
  return r.stdout.trim()
}
