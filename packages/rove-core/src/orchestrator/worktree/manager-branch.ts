import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { anchorBranchTip } from "./branch-anchor.ts"
import type { ExecCtx } from "./exec-deps.ts"
import { GitCommandError, type GitRunOpts, type GitRunResult } from "./git.ts"
import type { SalvageRecord } from "./salvage.ts"

export interface BranchDeps {
  runGit(exec: ExecHost, args: readonly string[], opts: GitRunOpts): Promise<GitRunResult>
  execAt(worktreePath: string): ExecHost
  findRepoFor(exec: ExecHost, worktreePath: string): Promise<string | null>
}

export async function branchExists(deps: BranchDeps, ctx: ExecCtx, branch: string): Promise<boolean> {
  const out = await deps.runGit(ctx.exec, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`], {
    cwd: ctx.dir,
    allowFail: true,
    readOnly: true,
  })
  return out.exitCode === 0
}

export type BranchDeleteOutcome = { readonly deleted: true } | { readonly deleted: false; readonly reason: string }

async function deleteBranchIn(
  deps: BranchDeps,
  exec: ExecHost,
  repo: string,
  branch: string,
  force: boolean,
): Promise<BranchDeleteOutcome> {
  if (!branch || branch === "HEAD") return { deleted: false, reason: "no branch to delete" }
  const out = await deps.runGit(exec, ["branch", force ? "-D" : "-d", branch], { cwd: repo, allowFail: true })
  if (out.exitCode === 0) return { deleted: true }
  if (!(await branchExists(deps, { exec, dir: repo, remote: exec.isRemote }, branch))) return { deleted: true }
  return {
    deleted: false,
    reason: out.stderr.trim() || out.stdout.trim() || `git branch exited ${out.exitCode}`,
  }
}

export async function deleteBranchAnchored(
  deps: BranchDeps,
  exec: ExecHost,
  repo: string,
  branch: string,
  opts: { readonly force: boolean; readonly onAnchor?: (record: SalvageRecord | null) => void },
): Promise<BranchDeleteOutcome> {
  if (opts.force) {
    try {
      const anchor = await anchorBranchTip(deps, exec, repo, branch)
      opts.onAnchor?.(anchor)
    } catch (err) {
      return { deleted: false, reason: `its commits could not be saved first: ${errorMessage(err)}` }
    }
  }
  return await deleteBranchIn(deps, exec, repo, branch, opts.force)
}

export async function branchHasUpstream(deps: BranchDeps, worktreePath: string, branch: string): Promise<boolean> {
  const out = await deps.runGit(
    deps.execAt(worktreePath),
    ["for-each-ref", "--format=%(upstream)", `refs/heads/${branch}`],
    {
      cwd: worktreePath,
      readOnly: true,
    },
  )
  return out.stdout.trim().length > 0
}

export async function hasLocalBranch(deps: BranchDeps, worktreePath: string, branch: string): Promise<boolean> {
  const out = await deps.runGit(
    deps.execAt(worktreePath),
    ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`],
    {
      cwd: worktreePath,
      allowFail: true,
      readOnly: true,
    },
  )
  return out.exitCode === 0
}

export async function renameBranch(
  deps: BranchDeps,
  worktreePath: string,
  from: string,
  to: string,
  onPhase?: (name: string) => void,
): Promise<void> {
  const exec = deps.execAt(worktreePath)
  if (from === to) return
  const repo = await deps.findRepoFor(exec, worktreePath)
  onPhase?.("git-find-repo")
  if (!repo) throw new Error(`renameBranch(): ${worktreePath} is not a git worktree`)
  const out = await deps.runGit(exec, ["branch", "-m", from, to], { cwd: repo, allowFail: true })
  onPhase?.("git-branch-m")
  if (out.exitCode === 0) return
  const ctx: ExecCtx = { exec, dir: repo, remote: exec.isRemote }
  if (!(await branchExists(deps, ctx, from)) && (await branchExists(deps, ctx, to))) return
  throw new GitCommandError(["branch", "-m", from, to], repo, out)
}
