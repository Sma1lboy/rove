import path from "node:path"
import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { DIRTY_WORKTREE_CODE, describeDirtyWorktreeWork } from "../errors.ts"
import { WORKTREE_REMOVE_CONCURRENCY, createLimiter } from "./concurrency.ts"
import { GitCommandError, type GitRunOpts, type GitRunResult } from "./git.ts"
import { type BranchDeps, deleteBranchAnchored } from "./manager-branch.ts"
import { canonicalize, isUnderManagedWorktreesRoot, requireAbsolute } from "./paths.ts"
import type { IgnoredWorkProbe } from "./salvage-ignored.ts"
import { type SalvageRecord, salvageWorktree } from "./salvage.ts"
import { runRepoTeardown } from "./teardown.ts"
import { parseWorktreeListPorcelain } from "./worktree-list.ts"

export interface WorktreeResidue {
  readonly path: string
  readonly reason: string
}

export interface RemoveOpts {
  readonly force?: boolean
  readonly deleteBranch?: boolean
  readonly repo?: string
  readonly branch?: string
  readonly onBranchKept?: (kept: { readonly branch: string; readonly reason: string }) => void
  readonly onSalvage?: (record: SalvageRecord | null) => void
  readonly onResidue?: (residue: WorktreeResidue) => void
}

export interface RemoveDeps {
  runGit(exec: ExecHost, args: readonly string[], opts: GitRunOpts): Promise<GitRunResult>
  execForPath(worktreePath: string): ExecHost
  findRepoFor(exec: ExecHost, worktreePath: string): Promise<string | null>
  currentBranch(worktreePath: string): Promise<string | null>
  dirtyPaths(worktreePath: string): Promise<readonly string[]>
  ignoredWork(worktreePath: string): Promise<IgnoredWorkProbe>
  branchDeps(): BranchDeps
}

async function isRegisteredWorktree(
  deps: RemoveDeps,
  exec: ExecHost,
  repo: string,
  worktreePath: string,
): Promise<boolean> {
  const out = await deps.runGit(exec, ["worktree", "list", "--porcelain"], {
    cwd: repo,
    allowFail: true,
    readOnly: true,
  })
  if (out.exitCode !== 0) return false
  const same = (a: string, b: string) => (exec.isRemote ? a === b : canonicalize(a) === canonicalize(b))
  return parseWorktreeListPorcelain(out.stdout).some((e) => e.path !== undefined && same(e.path, worktreePath))
}

async function deregisteredWorktreeResidue(exec: ExecHost, worktreePath: string): Promise<boolean> {
  const dotGit = await exec.readFile(`${worktreePath}/.git`)
  const pointer = dotGit
    ?.trim()
    .match(/^gitdir:\s*(.+)$/)?.[1]
    ?.trim()
  if (!pointer) return false
  const marker = "/worktrees/"
  const at = pointer.lastIndexOf(marker)
  if (at < 0) return false
  return await exec.exists(pointer.slice(0, at))
}

function dirtyRefusal(worktreePath: string, ignored: IgnoredWorkProbe, dirty: readonly string[] = []): string {
  return `${DIRTY_WORKTREE_CODE}: ${worktreePath} has ${describeDirtyWorktreeWork(ignored, dirty)} — forcing the removal salvages it to a ref first`
}

const removalSlot = createLimiter(WORKTREE_REMOVE_CONCURRENCY)

export function removeWorktree(deps: RemoveDeps, worktreePath: string, opts?: RemoveOpts): Promise<void> {
  return removalSlot(() => removeWorktreeNow(deps, worktreePath, opts))
}

async function removeWorktreeNow(deps: RemoveDeps, worktreePath: string, opts?: RemoveOpts): Promise<void> {
  requireAbsolute("path", worktreePath)
  const exec = deps.execForPath(worktreePath)
  const force = opts?.force === true

  if (!(await exec.exists(worktreePath))) {
    const goneRepo = opts?.repo ?? (await deps.findRepoFor(exec, path.dirname(worktreePath)))
    if (goneRepo) {
      await deps.runGit(exec, ["worktree", "prune"], { cwd: goneRepo, allowFail: true })
      if (opts?.deleteBranch === true && opts.branch) {
        const outcome = await deleteBranchAnchored(deps.branchDeps(), exec, goneRepo, opts.branch, { force })
        if (!outcome.deleted) opts.onBranchKept?.({ branch: opts.branch, reason: outcome.reason })
      }
    }
    return
  }

  const repo = await deps.findRepoFor(exec, worktreePath)
  if (repo === null || !(await isRegisteredWorktree(deps, exec, repo, worktreePath))) {
    if (await deregisteredWorktreeResidue(exec, worktreePath)) {
      opts?.onResidue?.({ path: worktreePath, reason: "a previous removal deregistered the worktree" })
      return
    }
    if (repo) {
      opts?.onResidue?.({ path: worktreePath, reason: "a previous removal deregistered the worktree" })
      return
    }
    if (!force) {
      throw new Error(`remove(): ${worktreePath} is not a git worktree`)
    }
    if (!isUnderManagedWorktreesRoot(worktreePath, opts?.repo)) {
      throw new Error(
        `remove(): ${worktreePath} has no reachable git repo and is not under a Rove worktrees root; refusing to delete it`,
      )
    }
    opts?.onSalvage?.(null)
    const teardown = await runRepoTeardown(exec, worktreePath)
    if (teardown.kind === "failed") console.error(`[rove] teardown.sh in ${worktreePath} failed (${teardown.reason})`)
    await exec.run(["rm", "-rf", worktreePath])
    if (await exec.exists(worktreePath)) {
      opts?.onResidue?.({ path: worktreePath, reason: "the directory could not be deleted" })
    }
    return
  }

  const branch = opts?.deleteBranch
    ? ((await deps.currentBranch(worktreePath).catch(() => null)) ?? opts.branch ?? null)
    : null

  if (force) {
    const salvaged = await salvageWorktree({ runGit: (e, a, o) => deps.runGit(e, a, o) }, exec, worktreePath)
    opts?.onSalvage?.(salvaged)
  } else {
    const dirty = await deps.dirtyPaths(worktreePath)
    if (dirty.length > 0) {
      throw new Error(dirtyRefusal(worktreePath, [], dirty))
    }
    const ignored = await deps.ignoredWork(worktreePath)
    if (ignored === "unknown" || ignored.length > 0) {
      throw new Error(dirtyRefusal(worktreePath, ignored))
    }
  }

  const teardown = await runRepoTeardown(exec, worktreePath)
  if (teardown.kind === "failed") console.error(`[rove] teardown.sh in ${worktreePath} failed (${teardown.reason})`)

  const args = force ? ["worktree", "remove", "--force", worktreePath] : ["worktree", "remove", worktreePath]
  const result = await deps.runGit(exec, args, { cwd: repo, allowFail: true })
  if (result.exitCode !== 0) {
    if (await isRegisteredWorktree(deps, exec, repo, worktreePath)) {
      throw new GitCommandError(args, repo, result)
    }
    opts?.onResidue?.({ path: worktreePath, reason: result.stderr.trim() || result.stdout.trim() || "unknown" })
  }

  await deps.runGit(exec, ["worktree", "prune"], { cwd: repo, allowFail: true })

  if (branch) {
    const outcome = await deleteBranchAnchored(deps.branchDeps(), exec, repo, branch, { force })
    if (!outcome.deleted) opts?.onBranchKept?.({ branch, reason: outcome.reason })
  }
}
