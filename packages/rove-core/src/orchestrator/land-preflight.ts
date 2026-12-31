import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { READ_ONLY_GIT_ENV } from "@sma1lboy/rove-core/lib/node/process/git-env.ts"
import { gitRepoOf } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import type { LandOutlook } from "@sma1lboy/rove-daemon/daemon/contracts/land-contracts.ts"
import { isDirtyOutput, parseDirtyPaths } from "./dirty-paths.ts"
import { EmptyBranchDirtyWorktreeError, EmptyBranchError, MainCheckoutDirtyError, MissingRefError } from "./errors.ts"
import { type WorktreeExecDeps, defaultExecDeps } from "./worktree/exec-deps.ts"
import { GitWorktreeManager } from "./worktree/manager.ts"

export type LandRefusal =
  | "DETACHED_HEAD"
  | "UNREADABLE_BASE"
  | "UNBORN_BASE"
  | "SAME_BRANCH"
  | "MAIN_CHECKOUT_DIRTY"
  | "MISSING_REF"
  | "EMPTY_BRANCH"
  | "EMPTY_BRANCH_DIRTY_WORKTREE"

export interface LandPreflight extends LandOutlook {
  readonly branch: string
  readonly landedOn: string
  readonly ahead?: number
  readonly baseDirty?: boolean
  readonly landed?: true
  readonly refusal?: LandRefusal
  readonly dirtyFiles?: readonly string[]
  readonly message?: string
  readonly baseDir: string
}

export function baseRepoCtx(repo: string, deps: WorktreeExecDeps): { exec: ExecHost; dir: string } {
  const basePath = deps.remoteBasePath(repo)
  return { exec: deps.execForRepo(repo), dir: basePath ?? repo }
}

export async function landGit(
  exec: ExecHost,
  dir: string,
  args: readonly string[],
  opts?: { readonly readOnly?: boolean },
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  const r = await exec.run(["git", ...args], { cwd: dir, env: opts?.readOnly ? READ_ONLY_GIT_ENV : undefined })
  return { stdout: r.stdout, stderr: r.stderr, exitCode: r.exitCode }
}

export async function isDirty(exec: ExecHost, dir: string): Promise<boolean> {
  return isDirtyOutput(
    (await landGit(exec, dir, ["status", "--porcelain", "--untracked-files=normal"], { readOnly: true })).stdout,
  )
}

async function dirtyIn(exec: ExecHost, dir: string): Promise<string[]> {
  return parseDirtyPaths(
    (await landGit(exec, dir, ["status", "--porcelain", "--untracked-files=normal"], { readOnly: true })).stdout,
  )
}

async function mergedInto(exec: ExecHost, dir: string, landedOn: string, branch: string): Promise<boolean> {
  const tip = (
    await landGit(exec, dir, ["rev-parse", "--verify", "--quiet", `${branch}^{commit}`], { readOnly: true })
  ).stdout.trim()
  if (!tip) return false
  const merges = await landGit(
    exec,
    dir,
    ["log", "--first-parent", "--merges", "--format=%P", `${tip}..${landedOn}`, "--"],
    { readOnly: true },
  )
  return merges.stdout.split("\n").some((parents) => parents.split(" ").slice(1).includes(tip))
}

export async function landPreflight(task: Task, deps: WorktreeExecDeps = defaultExecDeps): Promise<LandPreflight> {
  const refuse = (pf: Omit<LandPreflight, "message">, refusal: LandRefusal): LandPreflight => {
    const refused = { ...pf, refusal }
    return { ...refused, message: landRefusalError(task, refused).message }
  }
  const branch = task.branch.trim()
  if (!branch) throw new Error(`landPreflight: task ${task.id} has no branch to land (never materialised)`)
  const { exec, dir } = baseRepoCtx(gitRepoOf(task), deps)

  const headOut = await landGit(exec, dir, ["symbolic-ref", "--short", "HEAD"], { readOnly: true })
  const landedOn = headOut.stdout.trim()
  if (headOut.exitCode !== 0 || !landedOn) {
    const headCommit = await landGit(exec, dir, ["rev-parse", "--verify", "--quiet", "HEAD"], { readOnly: true })
    const detached = headCommit.exitCode === 0 && headCommit.stdout.trim().length > 0
    return refuse({ branch, landedOn: "", baseDir: dir }, detached ? "DETACHED_HEAD" : "UNREADABLE_BASE")
  }
  if (landedOn === branch) {
    return refuse({ branch, landedOn, baseDir: dir }, "SAME_BRANCH")
  }

  const baseDirty = await isDirty(exec, dir)
  const baseFiles = baseDirty ? await dirtyIn(exec, dir) : []
  const aheadOut = await landGit(exec, dir, ["rev-list", "--count", `${landedOn}..${branch}`], { readOnly: true })
  if (aheadOut.exitCode !== 0) {
    const baseHead = await landGit(exec, dir, ["rev-parse", "--verify", "--quiet", "HEAD"], { readOnly: true })
    if (baseHead.exitCode !== 0 || !baseHead.stdout.trim()) {
      return refuse({ branch, landedOn, baseDirty, baseDir: dir }, "UNBORN_BASE")
    }
    if (baseDirty)
      return refuse({ branch, landedOn, baseDirty, baseDir: dir, dirtyFiles: baseFiles }, "MAIN_CHECKOUT_DIRTY")
    return refuse({ branch, landedOn, baseDirty, baseDir: dir }, "MISSING_REF")
  }
  const parsed = Number.parseInt(aheadOut.stdout.trim(), 10)
  const base: LandPreflight = {
    branch,
    landedOn,
    baseDirty,
    baseDir: dir,
    ...(Number.isFinite(parsed) ? { ahead: parsed } : {}),
    ...(parsed === 0 && (await mergedInto(exec, dir, landedOn, branch)) ? { landed: true as const } : {}),
  }
  if (baseDirty) return refuse({ ...base, dirtyFiles: baseFiles }, "MAIN_CHECKOUT_DIRTY")
  if (base.ahead !== 0) return base

  const worktreePath = task.worktreePath.trim()
  if (worktreePath) {
    const manager = new GitWorktreeManager(deps)
    let dirty = false
    try {
      dirty = await manager.isDirty(worktreePath)
    } catch {
      dirty = false
    }
    if (dirty) {
      const wtExec = deps.execForPath(worktreePath)
      const files = await dirtyIn(wtExec, worktreePath)
      return refuse({ ...base, dirtyFiles: files }, "EMPTY_BRANCH_DIRTY_WORKTREE")
    }
  }
  return refuse(base, "EMPTY_BRANCH")
}

export function landRefusalError(task: Task, pf: LandPreflight & { readonly refusal: LandRefusal }): Error {
  switch (pf.refusal) {
    case "DETACHED_HEAD":
      return new Error(`landTask: base checkout at ${pf.baseDir} is in detached-HEAD state; check out a branch first`)
    case "UNREADABLE_BASE":
      return new Error(`landTask: could not read HEAD of the base checkout at ${pf.baseDir} — is it still a git repo?`)
    case "UNBORN_BASE":
      return new Error(
        `landTask: base checkout at ${pf.baseDir} is on '${pf.landedOn}' but has no commits yet, so there is nothing to merge '${pf.branch}' into; make the first commit there (or \`git merge --ff-only ${pf.branch}\`) and land again`,
      )
    case "SAME_BRANCH":
      return new Error(`landTask: base checkout is already on '${pf.branch}' — nothing to land onto`)
    case "MAIN_CHECKOUT_DIRTY":
      return new MainCheckoutDirtyError(gitRepoOf(task), pf.baseDir)
    case "MISSING_REF":
      return new MissingRefError(pf.branch, pf.landedOn, pf.baseDir)
    case "EMPTY_BRANCH_DIRTY_WORKTREE":
      return new EmptyBranchDirtyWorktreeError(pf.branch, pf.landedOn, task.worktreePath.trim(), [
        ...(pf.dirtyFiles ?? []),
      ])
    case "EMPTY_BRANCH":
      return new EmptyBranchError(pf.branch, pf.landedOn)
  }
}
