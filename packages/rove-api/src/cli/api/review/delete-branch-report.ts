import { spawnSync } from "node:child_process"
import { execHostForRepo } from "@sma1lboy/rove-core/exec/resolve.ts"
import { readOnlyGitProcessEnv } from "@sma1lboy/rove-core/lib/node/process/git-env.ts"
import { runAsync } from "@sma1lboy/rove-core/lib/node/process/run-async.ts"
import { getRemoteRepoConfig } from "@sma1lboy/rove-core/state/repos/remote-repos.ts"
import { sshComputerOf } from "@sma1lboy/rove-daemon/ssh-session.ts"

const REMOTE_TIMEOUT_MS = 30_000

export interface BranchDeletionReport {
  readonly branch: string
  readonly deleted: boolean
  readonly keptReason?: string
  readonly remote?: {
    readonly name: string
    readonly deleted: boolean
    readonly error?: string
  }
}

interface GitResult {
  readonly ok: boolean
  readonly stdout: string
  readonly stderr: string
}

function git(cwd: string, args: readonly string[], timeoutMs?: number): GitResult {
  try {
    const out = spawnSync("git", [...args], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: readOnlyGitProcessEnv(),
      ...(timeoutMs === undefined ? {} : { timeout: timeoutMs }),
    })
    return {
      ok: out.status === 0,
      stdout: (out.stdout ?? "").trim(),
      stderr: (out.stderr ?? "").trim() || (out.status === null ? `git ${args[0]} did not finish` : ""),
    }
  } catch (err) {
    return { ok: false, stdout: "", stderr: err instanceof Error ? err.message : String(err) }
  }
}

function localBranchExists(repo: string, branch: string): boolean {
  return git(repo, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`]).ok
}

function remoteFor(repo: string, branch: string): string {
  const configured = git(repo, ["config", "--get", `branch.${branch}.remote`])
  return configured.ok && configured.stdout.length > 0 ? configured.stdout : "origin"
}

async function remoteGit(repo: string, args: readonly string[]): Promise<GitResult> {
  const out = await runAsync("git", args, { cwd: repo, env: readOnlyGitProcessEnv(), timeoutMs: REMOTE_TIMEOUT_MS })
  return {
    ok: out.ok,
    stdout: out.stdout.trim(),
    stderr: out.stderr.trim() || (out.error ? `git ${args[0]} did not finish` : ""),
  }
}

async function deleteRemoteBranch(repo: string, branch: string): Promise<NonNullable<BranchDeletionReport["remote"]>> {
  const name = remoteFor(repo, branch)
  const push = await remoteGit(repo, ["push", name, "--delete", branch])
  if (push.ok) return { name, deleted: true }
  const remaining = await remoteGit(repo, ["ls-remote", "--heads", name, branch])
  if (remaining.ok && remaining.stdout.length === 0) return { name, deleted: true }
  return { name, deleted: false, error: push.stderr || "git push exited non-zero" }
}

async function sshBranchReport(repo: string, computer: string, branch: string): Promise<BranchDeletionReport> {
  const cwd = getRemoteRepoConfig(repo)?.basePath
  const argv = ["git", "show-ref", "--verify", "--quiet", `refs/heads/${branch}`]
  const code = cwd ? (await execHostForRepo(repo).run(argv, { cwd })).exitCode : -1
  if (code === 1) return { branch, deleted: true }
  const keptReason = code === 0 ? `the branch is still on ${computer}` : `could not look on ${computer}`
  return { branch, deleted: false, keptReason }
}

export async function reportBranchDeletion(
  repo: string,
  branch: string,
  opts: {
    readonly deleteBranch: boolean
    readonly force: boolean
    readonly deleteRemote: boolean
    readonly heldBy?: string
  },
): Promise<BranchDeletionReport | undefined> {
  if (!branch || (!opts.deleteBranch && !opts.deleteRemote)) return undefined

  if (opts.heldBy !== undefined) {
    const keptReason = `task "${opts.heldBy}" still uses this branch`
    return {
      branch,
      deleted: false,
      keptReason,
      ...(opts.deleteRemote
        ? { remote: { name: remoteFor(repo, branch), deleted: false, error: `skipped: ${keptReason}` } }
        : {}),
    }
  }

  const computer = sshComputerOf(repo)
  if (computer) return sshBranchReport(repo, computer, branch)

  let deleted = true
  let keptReason: string | undefined
  if (opts.deleteBranch) {
    if (localBranchExists(repo, branch)) {
      const retry = git(repo, ["branch", opts.force ? "-D" : "-d", branch])
      deleted = retry.ok || !localBranchExists(repo, branch)
      if (!deleted) keptReason = retry.stderr || retry.stdout || "git branch refused the delete"
    }
  } else {
    deleted = !localBranchExists(repo, branch)
  }

  return {
    branch,
    deleted,
    ...(keptReason ? { keptReason } : {}),
    ...(opts.deleteRemote ? { remote: await deleteRemoteBranch(repo, branch) } : {}),
  }
}
