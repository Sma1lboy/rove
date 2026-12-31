import path from "node:path"
import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import type { LostWork } from "@sma1lboy/rove-daemon/daemon/contracts/child-contracts.ts"
import { DIRTY_WORKTREE_CODE, describeFinding, describeLost } from "../errors.ts"
import { WORKTREE_REMOVE_CONCURRENCY, createLimiter } from "./concurrency.ts"
import { GitCommandError, type GitRunOpts, type GitRunResult } from "./git.ts"
import { type BranchDeps, deleteBranchAnchored } from "./manager-branch.ts"
import { isUnderManagedWorktreesRoot, requireAbsolute } from "./paths.ts"
import { forgetWorktree, worktreeEntry } from "./remove/forget.ts"
import { innerRepos } from "./remove/inner-repos.ts"
import { type Git, looseCommits } from "./remove/loose-commits.ts"
import { checkingPath, putBackUnchecked, setAside, wipeDeleted } from "./remove/set-aside.ts"
import type { PendingWork } from "./salvage-ignored.ts"
import { type SalvageOpts, type SalvageRecord, salvageWorktree } from "./salvage.ts"
import { runRepoTeardown } from "./teardown.ts"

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
  readonly onAnchor?: (record: SalvageRecord | null) => void
  readonly onLost?: (lost: LostWork) => void
  readonly onResidue?: (residue: WorktreeResidue) => void
}

export interface RemoveDeps {
  runGit(exec: ExecHost, args: readonly string[], opts: GitRunOpts): Promise<GitRunResult>
  execForPath(worktreePath: string): ExecHost
  findRepoFor(exec: ExecHost, worktreePath: string): Promise<string | null>
  currentBranch(worktreePath: string): Promise<string | null>
  pendingWork(worktreePath: string): Promise<PendingWork>
  branchDeps(): BranchDeps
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

function refusal(worktreePath: string, work: PendingWork, lost?: LostWork | null): Error | null {
  if (work.dirty.length === 0 && work.ignored.length === 0 && !lost) return null
  const rest = lost ? "" : " — forcing the removal salvages it to a ref first"
  return new Error(`${DIRTY_WORKTREE_CODE}: ${worktreePath} has ${describeFinding({ ...work, lost })}${rest}`)
}

export async function orphanLoss(deps: RemoveDeps, exec: ExecHost, dir: string): Promise<LostWork | null> {
  if ((await deps.findRepoFor(exec, dir)) || (await deregisteredWorktreeResidue(exec, dir))) return null
  return { names: await exec.readdir(dir), reason: "is not a git worktree: its repository cannot be reached" }
}

const removalSlot = createLimiter(WORKTREE_REMOVE_CONCURRENCY)

export function removeWorktree(deps: RemoveDeps, worktreePath: string, opts?: RemoveOpts): Promise<void> {
  return removalSlot(() => removeWorktreeNow(deps, worktreePath, opts))
}

async function removeWorktreeNow(deps: RemoveDeps, worktreePath: string, opts?: RemoveOpts): Promise<void> {
  requireAbsolute("path", worktreePath)
  const exec = deps.execForPath(worktreePath)
  const force = opts?.force === true

  const gitIn =
    (cwd: string): Git =>
    (args, env) =>
      deps.runGit(exec, args, { cwd, allowFail: true, env })
  const branchOpts = { force, onAnchor: opts?.onAnchor }
  const tellLost = (lost: LostWork) => {
    if (opts?.onLost) opts.onLost(lost)
    else console.error(`[rove] removing ${worktreePath}: ${describeLost(lost)}`)
  }
  const reportResidue = async () => {
    const reason = exec.isRemote ? null : await wipeDeleted(exec, worktreePath)
    if (reason !== null) opts?.onResidue?.({ path: worktreePath, reason })
  }

  const gone = !(await exec.exists(worktreePath))
  const goneRepo = gone ? (opts?.repo ?? (await deps.findRepoFor(exec, path.dirname(worktreePath)))) : null
  if (gone && !(goneRepo && !exec.isRemote && (await putBackUnchecked(gitIn(goneRepo), exec, worktreePath)))) {
    if (goneRepo) {
      const record = await forgetWorktree(gitIn(goneRepo), exec, worktreePath)
      if (record) opts?.onSalvage?.(record)
      if (opts?.deleteBranch === true && opts.branch) {
        const outcome = await deleteBranchAnchored(deps.branchDeps(), exec, goneRepo, opts.branch, branchOpts)
        if (!outcome.deleted) opts.onBranchKept?.({ branch: opts.branch, reason: outcome.reason })
      }
    }
    await reportResidue()
    return
  }

  const repo = await deps.findRepoFor(exec, worktreePath)
  const registered = repo === null ? undefined : await worktreeEntry(gitIn(repo), exec, worktreePath)
  if (repo === null || !registered) {
    if (await deregisteredWorktreeResidue(exec, worktreePath)) {
      opts?.onResidue?.({ path: worktreePath, reason: "a previous removal deregistered the worktree" })
      return
    }
    if (repo) {
      opts?.onResidue?.({ path: worktreePath, reason: "a previous removal deregistered the worktree" })
      return
    }
    const managed = isUnderManagedWorktreesRoot(worktreePath, opts?.repo)
    const lost = managed ? await orphanLoss(deps, exec, worktreePath) : null
    if (!force) {
      throw (
        refusal(worktreePath, { dirty: [], ignored: [] }, lost) ??
        new Error(`remove(): ${worktreePath} is not a git worktree`)
      )
    }
    if (!managed) {
      throw new Error(
        `remove(): ${worktreePath} has no reachable git repo and is not under a Rove worktrees root; refusing to delete it`,
      )
    }
    opts?.onSalvage?.(null)
    if (lost) tellLost(lost)
    const teardown = await runRepoTeardown(exec, worktreePath)
    if (teardown.kind === "failed") console.error(`[rove] teardown.sh in ${worktreePath} failed (${teardown.reason})`)
    await exec.run(["rm", "-rf", worktreePath])
    if (await exec.exists(worktreePath)) {
      opts?.onResidue?.({ path: worktreePath, reason: "the directory could not be deleted" })
    }
    return
  }

  if (registered.linked && registered.locked)
    throw new Error(`${worktreePath} is locked: \`git worktree unlock\` it, then remove it`)

  const branch = opts?.deleteBranch
    ? ((await deps.currentBranch(worktreePath).catch(() => null)) ?? opts.branch ?? null)
    : null

  const salvage = (how?: SalvageOpts) => salvageWorktree(deps, exec, worktreePath, how)
  if (force) {
    const { record, lost } = await salvage()
    opts?.onSalvage?.(record)
    if (lost) tellLost(lost)
  } else {
    const work = await deps.pendingWork(worktreePath)
    if (refusal(worktreePath, work)) throw refusal(worktreePath, work, (await salvage({ trial: true })).lost)
    const { record, lost } = await salvage({ onlyCommits: true })
    const refused = refusal(worktreePath, work, lost)
    if (refused) throw refused
    if (record) opts?.onSalvage?.(record)
  }
  const inner = !force && (await innerRepos(deps, exec, worktreePath)).length > 0
  const checkAgain = async (at: string) => {
    const { lost } = inner ? await salvage({ onlyCommits: true, trial: true }) : { lost: null }
    if (lost) return refusal(worktreePath, { dirty: [], ignored: [] }, lost)
    const refused = refusal(worktreePath, await deps.pendingWork(at))
    if (refused || (await looseCommits(gitIn(at), exec, at)).length === 0) return refused
    return new Error(`${worktreePath} got new commits while it was being removed`)
  }

  const teardown = await runRepoTeardown(exec, worktreePath)
  if (teardown.kind === "failed") console.error(`[rove] teardown.sh in ${worktreePath} failed (${teardown.reason})`)

  const aside =
    registered.linked &&
    (await setAside(gitIn(repo), exec, worktreePath, force ? { force } : { check: checkAgain, inner }))
  if (!aside) {
    const refused = inner ? await checkAgain(worktreePath) : null
    if (refused) throw refused
    const args = force || inner ? ["worktree", "remove", "--force", worktreePath] : ["worktree", "remove", worktreePath]
    const result = await deps.runGit(exec, args, { cwd: repo, allowFail: true })
    if (result.exitCode !== 0) {
      if (await worktreeEntry(gitIn(repo), exec, worktreePath)) {
        throw new GitCommandError(args, repo, result)
      }
      opts?.onResidue?.({ path: worktreePath, reason: result.stderr.trim() || result.stdout.trim() || "unknown" })
    }
  }

  for (const left of [worktreePath, checkingPath(worktreePath)]) await forgetWorktree(gitIn(repo), exec, left)

  if (branch) {
    const outcome = await deleteBranchAnchored(deps.branchDeps(), exec, repo, branch, branchOpts)
    if (!outcome.deleted) opts?.onBranchKept?.({ branch, reason: outcome.reason })
  }
  if (aside) await reportResidue()
}
