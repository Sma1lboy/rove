import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { gitRepoOf } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import type { Task, TaskId } from "@sma1lboy/rove-core/types/task.ts"
import type { LandResult } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { pathWithin, samePath } from "@sma1lboy/rove-daemon/path-identity.ts"
import { GitCommandFailedError, LandConflictError } from "./errors.ts"
import { baseRepoCtx, landGit as git, landPreflight, landRefusalError } from "./land-preflight.ts"
import { workspaceCapabilities } from "./workspace/index.ts"
import { type WorktreeExecDeps, defaultExecDeps } from "./worktree/exec-deps.ts"
import type { WorktreeResidue } from "./worktree/manager-remove.ts"
import type { GitWorktreeManager } from "./worktree/manager.ts"
import { canonicalize } from "./worktree/paths.ts"
import type { SalvageRecord } from "./worktree/salvage.ts"

export type { LandResult }

type LandStrategy = "merge" | "squash"

export interface LandTaskInput {
  readonly strategy?: LandStrategy
}

export interface LandTaskOpts {
  readonly strategy?: LandStrategy
  readonly deleteBranch?: boolean
  readonly removeWorktree?: boolean
  readonly callerCwd?: string
  readonly repo?: string
}

export interface LandDeps {
  readonly worktrees: Pick<GitWorktreeManager, "deleteBranch" | "remove">
  readonly clearWorktreePath: (id: TaskId | string) => Promise<void>
  readonly tearDownSession?: (id: TaskId | string) => Promise<void>
  readonly sharesWorktree?: (task: Task) => boolean
}

interface LandWorktreeCleanup {
  readonly removed: boolean
  readonly reason?: string
  readonly residue?: WorktreeResidue
  readonly salvaged?: SalvageRecord
}

export function assertOwnsBranch(task: Task): void {
  if (workspaceCapabilities(task).ownsBranch) return
  throw new Error("landTask: a directory task has no Rove-managed branch to land")
}

export async function landTaskWithCleanup(task: Task, opts: LandTaskOpts, deps: LandDeps): Promise<LandResult> {
  assertOwnsBranch(task)
  const result = await landTask(task, { strategy: opts.strategy })
  return finishLanded(task, result, opts, deps)
}

export async function finishLanded(
  task: Task,
  result: LandResult,
  opts: LandTaskOpts,
  deps: LandDeps,
): Promise<LandResult> {
  const worktree = opts.removeWorktree === false ? undefined : await removeLandedWorktree(task, opts.callerCwd, deps)
  let branchAnchor: SalvageRecord | null = null
  let branchKept: { readonly reason: string } | undefined
  const worktreeGone = !task.worktreePath.trim() || worktree?.removed === true
  if (opts.deleteBranch && !worktreeGone) {
    branchKept = {
      reason: worktree?.reason ?? `worktree ${task.worktreePath} was kept, and still has the branch checked out`,
    }
  } else if (opts.deleteBranch) {
    const outcome = await deps.worktrees.deleteBranch(gitRepoOf(task), result.branch, {
      force: true,
      onAnchor: (record) => {
        branchAnchor = record
      },
    })
    if (!outcome.deleted) branchKept = { reason: outcome.reason }
  }
  return {
    ...result,
    ...(worktree ? { worktree } : {}),
    ...(branchAnchor ? { branchAnchor } : {}),
    ...(branchKept ? { branchKept } : {}),
  }
}

async function removeLandedWorktree(
  task: Task,
  callerCwd: string | undefined,
  deps: LandDeps,
): Promise<LandWorktreeCleanup> {
  const worktreePath = task.worktreePath.trim()
  if (!worktreePath) return { removed: false, reason: "task has no worktree on disk (never materialised)" }
  const wt = canonicalize(worktreePath)
  if (samePath(wt, canonicalize(gitRepoOf(task))))
    return { removed: false, reason: "refusing to remove the base checkout" }
  if (deps.sharesWorktree?.(task)) {
    return { removed: false, reason: `kept ${worktreePath}: other tasks still run in this directory` }
  }
  if (callerCwd) {
    if (pathWithin(wt, canonicalize(callerCwd)) !== null) {
      return {
        removed: false,
        reason: `refusing to remove the caller's own worktree (${worktreePath}) — re-run from outside it`,
      }
    }
  }
  if (deps.tearDownSession) {
    try {
      await deps.tearDownSession(task.id)
    } catch {}
  }
  let left: Pick<LandWorktreeCleanup, "residue" | "salvaged"> = {}
  try {
    await deps.worktrees.remove(worktreePath, {
      onResidue: (residue) => {
        left = { ...left, residue }
      },
      onSalvage: (salvaged) => {
        if (salvaged) left = { ...left, salvaged }
      },
    })
  } catch (err) {
    return { removed: false, reason: errText(err) }
  }
  try {
    await deps.clearWorktreePath(task.id)
  } catch (err) {
    return {
      removed: true,
      reason: `worktree removed, but clearing the task's worktree path failed: ${errText(err)}`,
      ...left,
    }
  }
  return { removed: true, ...left }
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

async function conflictedFiles(exec: ExecHost, dir: string): Promise<string[]> {
  const out = await git(exec, dir, ["diff", "--name-only", "--diff-filter=U"], { readOnly: true })
  return out.stdout
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
}

export async function landTask(
  task: Task,
  input: LandTaskInput = {},
  deps: WorktreeExecDeps = defaultExecDeps,
): Promise<LandResult> {
  const strategy: LandStrategy = input.strategy ?? "merge"
  const preflight = await landPreflight(task, deps)
  if (preflight.refusal) throw landRefusalError(task, { ...preflight, refusal: preflight.refusal })
  const { branch, landedOn } = preflight
  const { exec, dir } = baseRepoCtx(gitRepoOf(task), deps)

  if (strategy === "squash") {
    const merge = await git(exec, dir, ["merge", "--squash", branch])
    if (merge.exitCode !== 0) {
      const files = await conflictedFiles(exec, dir)
      await git(exec, dir, ["merge", "--abort"]).catch(() => {})
      await git(exec, dir, ["reset", "--hard", "HEAD"]).catch(() => {})
      throw new LandConflictError(task.id, branch, files)
    }
    const commit = await git(exec, dir, ["commit", "--no-edit", "-m", `Land ${branch} (squash)`])
    if (commit.exitCode !== 0) {
      const staged = await git(exec, dir, ["diff", "--cached", "--quiet"], { readOnly: true })
      if (staged.exitCode === 0) {
        await git(exec, dir, ["reset", "--hard", "HEAD"]).catch(() => {})
        throw new Error(`landTask: '${branch}' has nothing to land onto '${landedOn}' (already merged or empty)`)
      }
      throw new GitCommandFailedError(
        `commit (squash-landing '${branch}' onto '${landedOn}')`,
        commit.stderr,
        "the squashed merge is left STAGED in the base checkout — fix the cause and `git commit` it, or `git reset --hard HEAD` to discard",
      )
    }
  } else {
    const before = (await git(exec, dir, ["rev-parse", "HEAD"], { readOnly: true })).stdout.trim()
    const merge = await git(exec, dir, ["merge", "--no-ff", "-m", `Land ${branch}`, branch])
    if (merge.exitCode !== 0) {
      const files = await conflictedFiles(exec, dir)
      await git(exec, dir, ["merge", "--abort"]).catch(() => {})
      if (files.length === 0) {
        throw new GitCommandFailedError(
          `merge --no-ff (landing '${branch}' onto '${landedOn}')`,
          merge.stderr,
          "the merge was aborted, so the base checkout is unchanged",
        )
      }
      throw new LandConflictError(task.id, branch, files)
    }
    const after = (await git(exec, dir, ["rev-parse", "HEAD"], { readOnly: true })).stdout.trim()
    if (before === after) {
      throw new Error(`landTask: '${branch}' has nothing to land onto '${landedOn}' (already merged or empty)`)
    }
  }

  const shaOut = await git(exec, dir, ["rev-parse", "--short", "HEAD"], { readOnly: true })
  return { branch, strategy, landedOn, commit: shaOut.stdout.trim() }
}
