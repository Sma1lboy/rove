import path from "node:path"
import { type ExecHost, LocalExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { READ_ONLY_GIT_ENV } from "@sma1lboy/rove-core/lib/node/process/git-env.ts"
import type {
  CheckpointRecord,
  RewindPlan,
  RewindRequest,
  RewindResult,
  TakeCheckpointOpts,
  TakeCheckpointResult,
} from "@sma1lboy/rove-daemon/daemon/contracts/checkpoint-contracts.ts"
import type { LostWork } from "@sma1lboy/rove-daemon/daemon/contracts/child-contracts.ts"
import { DEFAULT_CLONE_DIRS } from "../../state/repos/worktree-clone.ts"
import type { AdoptableWorktree, WorktreeInfo, WorktreeManager } from "../../types/worktree.ts"
import { parseDirtyPaths, splitIgnored } from "../dirty-paths.ts"
import { checkoutProgressReader } from "./checkout-progress.ts"
import {
  type CheckpointDeps,
  deleteTaskCheckpoints,
  listCheckpoints,
  moveTaskCheckpoints,
  settleRewinds,
  takeCheckpoint,
} from "./checkpoint.ts"
import { type CloneIgnoredDeps, cloneIgnoredDirs, defaultCloneDeps, regenerableDirNames } from "./clone-ignored.ts"
import { type ExecCtx, type WorktreeExecDeps, defaultExecDeps } from "./exec-deps.ts"
import { GitCommandError, type GitRunOpts, type GitRunResult, pastHalfMadeWorktree } from "./git.ts"
import {
  type BranchDeleteOutcome,
  type BranchDeps,
  branchExists,
  branchHasUpstream,
  deleteBranchAnchored,
  hasLocalBranch,
  renameBranch,
} from "./manager-branch.ts"
import {
  type ListDeps,
  adoptablePaths,
  listAllAdoptable,
  listBranchNames,
  listManaged,
  unreadableWorktreeNames,
} from "./manager-list.ts"
import { type RemoveDeps, type RemoveOpts, orphanLoss, removeWorktree } from "./manager-remove.ts"
import { canonicalize, remoteWorktreePathFor, requireAbsolute, worktreePathFor } from "./paths.ts"
import { WorktreePool } from "./pool.ts"
import { forgetWorktree } from "./remove/forget.ts"
import { hiddenEdits } from "./remove/hidden-edits.ts"
import { resolveWorktreeStart } from "./resolve-start.ts"
import { layOut } from "./rewind/lay-out.ts"
import { cutOffIn } from "./rewind/put-back.ts"
import { planRewind, rewind } from "./rewind/rewind.ts"
import {
  type IgnoredWorkProbe,
  MAX_IGNORED_ENTRY_KB,
  type PendingWork,
  ignoredKb,
  smallIgnoredPaths,
} from "./salvage-ignored.ts"
import { type SalvageOpts, type SalvageRecord, salvageWorktree } from "./salvage.ts"
import { parseWorktreeListPorcelain } from "./worktree-list.ts"

export class GitWorktreeManager implements WorktreeManager {
  readonly pool: WorktreePool

  constructor(
    private readonly execDeps: WorktreeExecDeps = defaultExecDeps,
    private readonly cloneDeps: (exec: ExecHost) => CloneIgnoredDeps = defaultCloneDeps,
    pool?: WorktreePool,
  ) {
    this.pool = pool ?? new WorktreePool(cloneDeps(new LocalExecHost()))
  }

  private ctxFor(repoKey: string): ExecCtx {
    const basePath = this.execDeps.remoteBasePath(repoKey)
    return basePath
      ? { exec: this.execDeps.execForRepo(repoKey), dir: basePath, remote: true }
      : { exec: this.execDeps.execForRepo(repoKey), dir: repoKey, remote: false }
  }

  private async runGitOnce(exec: ExecHost, args: readonly string[], opts: GitRunOpts): Promise<GitRunResult> {
    if (!opts.cwd) {
      throw new Error("runGit(): cwd is required; refusing to inherit from process.cwd()")
    }
    const env = opts.readOnly ? { ...opts.env, ...READ_ONLY_GIT_ENV } : opts.env
    const r = await exec.run(["git", ...args], { cwd: opts.cwd, env, onStderr: opts.onStderr })
    return { stdout: r.stdout, stderr: r.stderr, exitCode: r.exitCode }
  }

  private async runGit(exec: ExecHost, args: readonly string[], opts: GitRunOpts): Promise<GitRunResult> {
    const result = await pastHalfMadeWorktree(() => this.runGitOnce(exec, args, opts))
    if (result.exitCode !== 0 && !opts.allowFail) {
      throw new GitCommandError(args, opts.cwd, result)
    }
    return result
  }
  async create(
    repo: string,
    branch: string,
    worktreePath: string,
    baseRef?: string,
    onProgress?: (percent: number) => void,
  ): Promise<WorktreeInfo> {
    const ctx = this.ctxFor(repo)
    requireAbsolute("repo", ctx.dir)
    requireAbsolute("path", worktreePath)
    if (!branch) throw new Error("create(): branch must be a non-empty string")

    if (await ctx.exec.exists(worktreePath)) {
      const existing = await this.tryDescribe(ctx, worktreePath)
      if (existing) {
        if (existing.branch !== branch) {
          throw new Error(
            `worktree at ${worktreePath} is on branch '${existing.branch}', refusing to hijack to '${branch}'`,
          )
        }
        return existing
      }
      throw new Error(`create(): ${worktreePath} exists but is not a registered git worktree`)
    }

    await ctx.exec.mkdirp(path.dirname(worktreePath))

    let args: readonly string[] = []
    const added = await pastHalfMadeWorktree(async () => {
      const exists = await branchExists(this.branchDeps(), ctx, branch)
      args = exists
        ? ["worktree", "add", worktreePath, branch]
        : baseRef
          ? ["worktree", "add", "-b", branch, worktreePath, await resolveWorktreeStart(ctx.exec, ctx.dir, baseRef)]
          : ["worktree", "add", "-b", branch, worktreePath]
      return this.runGitOnce(ctx.exec, args, {
        cwd: ctx.dir,
        ...(onProgress ? { onStderr: checkoutProgressReader(onProgress) } : {}),
      })
    })
    if (added.exitCode !== 0) throw new GitCommandError(args, ctx.dir, added)

    const info = await this.tryDescribe(ctx, worktreePath)
    if (!info) {
      throw new Error(`create(): git reported success but ${worktreePath} is not a worktree`)
    }
    if (info.branch !== branch) {
      throw new Error(
        `create(): post-condition failed — expected branch '${branch}' at ${worktreePath}, got '${info.branch}'`,
      )
    }
    return info
  }

  async createForTask(args: {
    repo: string
    slug: string
    branch: string
    baseRef?: string
    onProgress?: (percent: number) => void
    pooled?: boolean
    root?: "projects"
  }): Promise<WorktreeInfo> {
    const basePath = this.execDeps.remoteBasePath(args.repo)
    const target = basePath
      ? remoteWorktreePathFor(basePath, args.slug)
      : worktreePathFor(args.repo, args.slug, args.root)
    const ctx = this.ctxFor(args.repo)
    const pooled = args.pooled === true && !ctx.remote && !ctx.exec.isRemote
    if (pooled && (await this.pool.claim({ repo: args.repo, target, branch: args.branch, baseRef: args.baseRef }))) {
      const claimed = await this.tryDescribe(ctx, target)
      if (claimed?.branch === args.branch) {
        this.pool.refill(args.repo)
        return claimed
      }
    }
    const skipClone = ctx.remote || (await ctx.exec.exists(target))
    const info = await this.create(args.repo, args.branch, target, args.baseRef, args.onProgress)
    if (!skipClone) await cloneIgnoredDirs(ctx.exec, args.repo, info.path, this.cloneDeps(ctx.exec))
    if (pooled) this.pool.refill(args.repo)
    return info
  }

  async remove(worktreePath: string, opts?: RemoveOpts): Promise<void> {
    await removeWorktree(this.removeDeps(), worktreePath, opts)
  }

  private removeDeps(): RemoveDeps {
    return {
      runGit: (exec, args, runOpts) => this.runGit(exec, args, runOpts),
      execForPath: (p) => this.execDeps.execForPath(p),
      findRepoFor: (exec, p) => this.findRepoFor(exec, p),
      currentBranch: (p) => this.currentBranch(p),
      pendingWork: (p) => this.pendingWork(p),
      branchDeps: () => this.branchDeps(),
    }
  }

  async lossOnRemoval(worktreePath: string, opts?: SalvageOpts): Promise<LostWork | null> {
    const exec = this.execAt(worktreePath)
    if (!(await exec.exists(worktreePath))) return null
    if (!(await this.findRepoFor(exec, worktreePath))) return orphanLoss(this.removeDeps(), exec, worktreePath)
    return (await salvageWorktree(this.checkpointDeps(), exec, worktreePath, { ...opts, trial: true })).lost
  }

  async deleteBranch(
    repo: string,
    branch: string,
    opts?: {
      readonly force?: boolean
      readonly onAnchor?: (record: SalvageRecord | null) => void
    },
  ): Promise<BranchDeleteOutcome> {
    const ctx = this.ctxFor(repo)
    requireAbsolute("repo", ctx.dir)
    return await deleteBranchAnchored(this.branchDeps(), ctx.exec, ctx.dir, branch, {
      force: opts?.force === true,
      onAnchor: opts?.onAnchor,
    })
  }

  private execAt(worktreePath: string): ExecHost {
    requireAbsolute("path", worktreePath)
    return this.execDeps.execForPath(worktreePath)
  }

  private branchDeps(): BranchDeps {
    return {
      runGit: (exec, args, opts) => this.runGit(exec, args, opts),
      execAt: (worktreePath) => this.execAt(worktreePath),
      findRepoFor: (exec, worktreePath) => this.findRepoFor(exec, worktreePath),
    }
  }

  private listDeps(): ListDeps {
    return {
      ctxFor: (repoKey) => this.ctxFor(repoKey),
      runGitStdout: async (ctx, args) => (await this.runGit(ctx.exec, args, { cwd: ctx.dir, readOnly: true })).stdout,
      runGitStdoutAt: async (ctx, cwd, args) => (await this.runGit(ctx.exec, args, { cwd, readOnly: true })).stdout,
      isDirty: (worktreePath) => this.isDirty(worktreePath),
    }
  }

  list(repo: string): Promise<readonly WorktreeInfo[]> {
    return listManaged(this.listDeps(), repo)
  }

  listAll(repo: string, wanted?: (path: string) => boolean): Promise<readonly AdoptableWorktree[]> {
    return listAllAdoptable(this.listDeps(), repo, wanted)
  }

  listAdoptablePaths(repo: string): Promise<readonly { readonly path: string; readonly branch: string }[]> {
    return adoptablePaths(this.listDeps(), this.ctxFor(repo))
  }

  listUnreadableWorktrees(repo: string): Promise<readonly string[]> {
    return unreadableWorktreeNames(this.listDeps(), this.ctxFor(repo))
  }

  listBranchNames(repo: string): Promise<readonly string[]> {
    return listBranchNames(this.listDeps(), repo)
  }

  async pathExists(worktreePath: string): Promise<boolean> {
    return this.execAt(worktreePath).exists(worktreePath)
  }

  async forgetMissing(repo: string, worktreePath: string): Promise<void> {
    const ctx = this.ctxFor(repo)
    requireAbsolute("repo", ctx.dir)
    await forgetWorktree(
      (args, env) => this.runGit(ctx.exec, args, { cwd: ctx.dir, allowFail: true, env }),
      ctx.exec,
      worktreePath,
    )
  }

  async isDirty(worktreePath: string): Promise<boolean> {
    return (await this.dirtyPaths(worktreePath)).length > 0
  }

  async dirtyPaths(worktreePath: string): Promise<string[]> {
    const out = await this.runGit(this.execAt(worktreePath), ["status", "--porcelain", "--untracked-files=normal"], {
      cwd: worktreePath,
      readOnly: true,
    })
    return parseDirtyPaths(out.stdout)
  }

  async pendingWork(worktreePath: string): Promise<PendingWork> {
    const exec = this.execAt(worktreePath)
    const both = await this.runGit(exec, ["status", "--porcelain", "--untracked-files=normal", "--ignored=matching"], {
      cwd: worktreePath,
      allowFail: true,
      readOnly: true,
    }).catch(() => null)
    const seen = both?.exitCode === 0 ? splitIgnored(both.stdout) : null
    const shown = seen?.dirty ?? (await this.dirtyPaths(worktreePath))
    const dirty = shown.length > 0 ? shown : await hiddenEdits(exec, worktreePath)
    if (dirty.length > 0 || seen?.ignored.length === 0) return { dirty, ignored: [] }
    try {
      if (seen && (await this.onlyDiscardable(exec, worktreePath, seen.ignored))) return { dirty, ignored: [] }
      return { dirty, ignored: await this.ignoredWork(worktreePath) }
    } catch {
      return { dirty, ignored: "unknown" }
    }
  }

  private async onlyDiscardable(exec: ExecHost, worktreePath: string, ignored: readonly string[]): Promise<boolean> {
    if (!ignored.every((p) => p.endsWith("/") && DEFAULT_CLONE_DIRS.includes(path.posix.basename(p)))) return false
    const parents = [...new Set(ignored.map((p) => path.posix.dirname(p)))].filter((p) => p !== ".")
    if (parents.length > 0) {
      const out = await this.runGit(exec, ["ls-files", "-z", "--", ...parents], {
        cwd: worktreePath,
        allowFail: true,
        readOnly: true,
        env: { GIT_LITERAL_PATHSPECS: "1" },
      })
      if (out.exitCode !== 0) return false
      const tracked = out.stdout.split("\0")
      if (!parents.every((parent) => tracked.some((file) => file.startsWith(`${parent}/`)))) return false
    }
    const regenerable = regenerableDirNames(exec, worktreePath, this.cloneDeps(exec))
    const measured = ignored.filter((p) => !regenerable.includes(path.posix.basename(p)))
    if (measured.length === 0) return true
    const sizes = await ignoredKb(exec, worktreePath, measured)
    return measured.every((p) => (sizes.get(p) ?? 0) > MAX_IGNORED_ENTRY_KB)
  }

  async ignoredWork(worktreePath: string): Promise<IgnoredWorkProbe> {
    const exec = this.execAt(worktreePath)
    return smallIgnoredPaths(exec, worktreePath, regenerableDirNames(exec, worktreePath, this.cloneDeps(exec)))
  }

  private checkpointDeps(): CheckpointDeps {
    return { runGit: (exec, args, opts) => this.runGit(exec, args, opts) }
  }

  takeCheckpoint(worktreePath: string, taskId: string, opts?: TakeCheckpointOpts): Promise<TakeCheckpointResult> {
    return takeCheckpoint(this.checkpointDeps(), this.execAt(worktreePath), worktreePath, taskId, opts)
  }

  listCheckpoints(worktreePath: string, taskId: string): Promise<CheckpointRecord[]> {
    return listCheckpoints(this.checkpointDeps(), this.execAt(worktreePath), worktreePath, taskId)
  }

  layOut(worktreePath: string, checkpoint: CheckpointRecord): Promise<void> {
    return layOut(this.checkpointDeps(), this.execAt(worktreePath), worktreePath, checkpoint)
  }

  async settleRewinds(worktreePath: string): Promise<void> {
    if (await cutOffIn(worktreePath))
      await settleRewinds(this.checkpointDeps(), this.execAt(worktreePath), worktreePath)
  }

  planRewind(worktreePath: string, taskId: string, req: RewindRequest): Promise<RewindPlan> {
    return planRewind(this.checkpointDeps(), this.execAt(worktreePath), worktreePath, taskId, req)
  }

  rewindToCheckpoint(worktreePath: string, taskId: string, req: number | RewindRequest): Promise<RewindResult> {
    const request = typeof req === "number" ? { to: req } : req
    return rewind(this.checkpointDeps(), this.execAt(worktreePath), worktreePath, taskId, request)
  }

  async deleteTaskCheckpoints(repo: string, taskId: string): Promise<number> {
    const ctx = this.ctxFor(repo)
    requireAbsolute("repo", ctx.dir)
    return deleteTaskCheckpoints(this.checkpointDeps(), ctx.exec, ctx.dir, taskId)
  }

  async moveTaskCheckpoints(repo: string, fromId: string, toId: string): Promise<number | null> {
    const ctx = this.ctxFor(repo)
    requireAbsolute("repo", ctx.dir)
    return moveTaskCheckpoints(this.checkpointDeps(), ctx.exec, ctx.dir, fromId, toId)
  }

  async currentBranch(worktreePath: string): Promise<string> {
    const out = await this.runGit(this.execAt(worktreePath), ["rev-parse", "--abbrev-ref", "HEAD"], {
      cwd: worktreePath,
      readOnly: true,
    })
    const name = out.stdout.trim()
    if (!name || name === "HEAD") {
      throw new Error(`currentBranch(): ${worktreePath} is in detached-HEAD state`)
    }
    return name
  }

  branchHasUpstream(worktreePath: string, branch: string): Promise<boolean> {
    return branchHasUpstream(this.branchDeps(), worktreePath, branch)
  }

  hasLocalBranch(worktreePath: string, branch: string): Promise<boolean> {
    return hasLocalBranch(this.branchDeps(), worktreePath, branch)
  }

  renameBranch(worktreePath: string, from: string, to: string, onPhase?: (name: string) => void): Promise<void> {
    return renameBranch(this.branchDeps(), worktreePath, from, to, onPhase)
  }

  private async tryDescribe(ctx: ExecCtx, worktreePath: string): Promise<WorktreeInfo | null> {
    const out = await this.runGit(ctx.exec, ["worktree", "list", "--porcelain"], { cwd: ctx.dir, readOnly: true })
    const entries = parseWorktreeListPorcelain(out.stdout)
    const norm = (p: string) => (ctx.remote ? p : canonicalize(p))
    const target = norm(worktreePath)
    const match = entries.find((e) => e.path && norm(e.path) === target)
    if (!match || !match.path || !match.branch || match.detached) return null
    return {
      path: worktreePath,
      branch: match.branch,
      head: match.head ?? "",
      dirty: await this.isDirty(match.path),
    }
  }

  private async findRepoFor(exec: ExecHost, worktreePath: string): Promise<string | null> {
    try {
      const out = await this.runGit(exec, ["rev-parse", "--git-common-dir"], {
        cwd: worktreePath,
        allowFail: true,
        readOnly: true,
      })
      if (out.exitCode !== 0) return null
      const gitDir = out.stdout.trim()
      if (!gitDir) return null
      const absolute = path.isAbsolute(gitDir) ? gitDir : path.resolve(worktreePath, gitDir)
      const base = path.basename(absolute)
      return base === ".git" ? path.dirname(absolute) : absolute
    } catch (err) {
      if (err instanceof GitCommandError) return null
      throw err
    }
  }
}
