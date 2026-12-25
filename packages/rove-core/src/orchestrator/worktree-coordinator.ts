import { basename } from "node:path"
import { taskWorktreePaths } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import { PLACEHOLDER_TASK_TITLE } from "@sma1lboy/rove-core/orchestrator/title.ts"
import type { Task, TaskId, VendorId } from "@sma1lboy/rove-core/types/task.ts"
import { DEFAULT_TASK_VENDOR } from "@sma1lboy/rove-core/types/task.ts"
import { samePath } from "@sma1lboy/rove-daemon/path-identity.ts"
import { gitRepoOf } from "@sma1lboy/rove-daemon/task-tree.ts"
import { isRemoteRepoKey } from "../state/repos/repos.ts"
import type { AdoptableWorktree } from "../types/worktree.ts"
import { deriveRepoBranch } from "./branch-prefix.ts"
import { uniqueBranchName } from "./branch-style.ts"
import { ForkUnsupportedError, InvalidWorktreeNameError, WorktreePathTakenError } from "./errors.ts"
import type { TaskIndexStore } from "./index/store.ts"
import {
  type MaterialisedExtras,
  extrasToMaterialise,
  materialiseExtras,
  rollbackWorktree,
  scaleProgress,
} from "./multi-repo.ts"
import { type WorkspaceRegistry, workspaceBackendId } from "./workspace/index.ts"
import type { GitWorktreeManager } from "./worktree/manager.ts"
import { worktreePathFor } from "./worktree/paths.ts"
import { SlugAllocator } from "./worktree/slug-allocator.ts"

const WORKTREE_NAME_RE = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/

type CanonPath = (p: string) => string

type EnsureProject = (repo: string) => Promise<unknown>

export interface AdoptWorktreeInput {
  readonly repo: string
  readonly worktreePath: string
  readonly branch?: string
  readonly vendor?: VendorId
  readonly title?: string
  readonly ifExists?: "error" | "return"
}

export class WorktreeCoordinator {
  private readonly store: TaskIndexStore
  private readonly worktrees: GitWorktreeManager
  private readonly workspaces: WorkspaceRegistry
  private readonly canonPath: CanonPath
  private readonly ensureProject: EnsureProject
  private readonly slugs: SlugAllocator
  private readonly worktreeLocks = new Map<TaskId, { readonly work: Promise<string>; readonly forked: boolean }>()
  private readonly adoptLocks = new Map<string, Promise<Task>>()
  private readonly reservedBranches = new Set<string>()

  constructor(
    store: TaskIndexStore,
    worktrees: GitWorktreeManager,
    workspaces: WorkspaceRegistry,
    canonPath: CanonPath,
    ensureProject: EnsureProject,
  ) {
    this.store = store
    this.worktrees = worktrees
    this.workspaces = workspaces
    this.canonPath = canonPath
    this.ensureProject = ensureProject
    this.slugs = new SlugAllocator((repo) =>
      this.store
        .list()
        .flatMap((t) => [
          ...(samePath(gitRepoOf(t), repo) ? [t.worktreePath] : []),
          ...(t.extraRepos ?? []).filter((x) => samePath(x.repo, repo)).map((x) => x.worktreePath),
        ])
        .map((path) => path.match(/([^/\\]+)[/\\]*$/)?.[1] ?? "")
        .filter((s) => s.length > 0),
    )
  }

  async claimWorktreeName(repo: string, name: string): Promise<string> {
    if (!WORKTREE_NAME_RE.test(name)) throw new InvalidWorktreeNameError(name)
    return await this.slugs.claim(repo, name)
  }

  private heldByAnother(task: Task): boolean {
    return this.store
      .list()
      .some(
        (t) =>
          t.id !== task.id && t.kind === "task" && !t.sharesWorkspaceOf && samePath(t.worktreePath, task.worktreePath),
      )
  }

  async standsAt(task: Task): Promise<boolean> {
    const at = task.worktreePath
    if (!(await this.worktrees.pathExists(at))) return false
    const backend = workspaceBackendId(task)
    if (backend !== "git-worktree" && backend !== "cow-clone") return true
    const linked =
      (await this.worktrees.pathExists(`${at}/.git`)) && !(await this.worktrees.pathExists(`${at}/.git/HEAD`))
    if (!linked) throw new WorktreePathTakenError(at)
    if (!this.heldByAnother(task)) return true
    return (await this.worktrees.currentBranch(at).catch(() => "")) === task.branch
  }

  toRemake(task: Task): Task {
    const missing = { ...task, worktreePath: "" }
    if (this.heldByAnother(task)) return { ...missing, worktreeName: undefined }
    const repo = gitRepoOf(task)
    const name = basename(task.worktreePath)
    if (isRemoteRepoKey(repo) || workspaceBackendId(task) === "layerfs" || !WORKTREE_NAME_RE.test(name)) return missing
    const same = samePath(worktreePathFor(repo, name, task.worktreeRoot), task.worktreePath)
    return same ? { ...missing, worktreeName: name } : missing
  }

  beingMade(id: TaskId): Promise<string> | undefined {
    return this.worktreeLocks.get(id)?.work
  }

  forget(id: TaskId): void {
    this.worktreeLocks.delete(id)
  }

  async ensure(task: Task, onProgress?: (percent: number) => void, forkFrom?: string): Promise<string> {
    const inflight = this.worktreeLocks.get(task.id)
    if (inflight) {
      if (forkFrom && !inflight.forked) {
        await inflight.work.catch(() => {})
        throw new ForkUnsupportedError("the task was entered before its clone was made")
      }
      return inflight.work
    }
    const work = this.createWorktree(task, onProgress, forkFrom)
    this.worktreeLocks.set(task.id, { work, forked: forkFrom !== undefined })
    try {
      return await work
    } finally {
      this.worktreeLocks.delete(task.id)
    }
  }

  private async createWorktree(task: Task, onProgress?: (percent: number) => void, forkFrom?: string): Promise<string> {
    const extrasMissing = await extrasToMaterialise(this.worktrees, task.extraRepos)
    if (task.worktreePath && extrasMissing.length === 0) return task.worktreePath
    const total = (task.worktreePath ? 0 : 1) + extrasMissing.length
    const primary = task.worktreePath
      ? undefined
      : await this.createPrimary(task, scaleProgress(onProgress, 0, total), forkFrom)
    const branch = primary?.branch ?? task.branch
    const undoPrimary = async (): Promise<void> => {
      if (!primary) return
      await rollbackWorktree(this.workspaces.get(workspaceBackendId(task)), {
        path: primary.path,
        ...(primary.fresh ? { fresh: { repo: gitRepoOf(task), branch } } : {}),
      })
      this.slugs.cancel(gitRepoOf(task), primary.slug)
    }
    let extras: MaterialisedExtras | undefined
    try {
      if (extrasMissing.length > 0) {
        extras = await materialiseExtras({
          worktrees: this.worktrees,
          backend: this.workspaces.get("git-worktree"),
          slugs: this.slugs,
          task,
          branch,
          progressFor: (i) => scaleProgress(onProgress, (primary ? 1 : 0) + i, total),
        })
      }
    } catch (err) {
      await undoPrimary()
      throw err
    }
    try {
      await this.store.update(task.id, {
        ...(primary ? { worktreePath: primary.path, branch, worktreeRemoved: undefined } : {}),
        ...(extras ? { extraRepos: extras.extraRepos } : {}),
      })
    } catch (err) {
      for (const wt of [...(extras?.created ?? [])].reverse()) {
        await rollbackWorktree(this.workspaces.get("git-worktree"), wt)
      }
      for (const { repo, slug } of extras?.slugs ?? []) this.slugs.cancel(repo, slug)
      await undoPrimary()
      throw err
    }
    if (primary) this.slugs.commit(gitRepoOf(task), primary.slug)
    for (const { repo, slug } of extras?.slugs ?? []) this.slugs.commit(repo, slug)
    return primary?.path ?? task.worktreePath
  }

  private async createPrimary(
    task: Task,
    onProgress?: (percent: number) => void,
    forkFrom?: string,
  ): Promise<{ path: string; branch: string; slug: string; fresh: boolean }> {
    const slug = task.worktreeName || (await this.slugs.allocate(gitRepoOf(task)))
    const branch = task.branch || (await this.deriveAutoBranch(task))
    const baseRef = task.baseRef
    try {
      const fresh = !(await this.worktrees.listBranchNames(gitRepoOf(task))).includes(branch)
      const handle = await this.workspaces.get(workspaceBackendId(task)).materialize({
        repo: gitRepoOf(task),
        slug,
        branch,
        baseRef,
        onProgress,
        forkFrom,
        ...(task.worktreeRoot ? { root: task.worktreeRoot } : {}),
        pooled: forkFrom === undefined && (task.extraRepos ?? []).length === 0 && !task.worktreeRoot,
      })
      return { path: handle.path, branch, slug, fresh }
    } catch (err) {
      this.slugs.cancel(gitRepoOf(task), slug)
      throw err
    } finally {
      this.reservedBranches.delete(branch)
    }
  }

  private async deriveAutoBranch(task: Task): Promise<string> {
    const names = await this.worktrees.listBranchNames(gitRepoOf(task))
    const base = deriveRepoBranch(gitRepoOf(task), task.title, names, task.id)
    const taken = new Set([...names, ...this.reservedBranches])
    const branch = uniqueBranchName(base, taken, task.id)
    this.reservedBranches.add(branch)
    return branch
  }

  async discoverAdoptable(repo: string): Promise<readonly AdoptableWorktree[]> {
    const linked = new Set(
      this.store
        .list()
        .flatMap((t) => taskWorktreePaths(t))
        .map((p) => this.canonPath(p)),
    )
    return this.worktrees.listAll(repo, (path) => !linked.has(this.canonPath(path)))
  }

  async adopt(input: AdoptWorktreeInput): Promise<Task> {
    const target = this.canonPath(input.worktreePath)
    const inflight = this.adoptLocks.get(target)
    if (inflight) return inflight
    const work = this.adoptLocked(input, target)
    this.adoptLocks.set(target, work)
    try {
      return await work
    } finally {
      this.adoptLocks.delete(target)
    }
  }

  private async adoptLocked(input: AdoptWorktreeInput, target: string): Promise<Task> {
    const holders = this.store.list().filter((t) => taskWorktreePaths(t).some((p) => this.canonPath(p) === target))
    const existing = holders.find((t) => !t.sharesWorkspaceOf) ?? holders[0]
    if (existing) {
      if (input.ifExists === "return") return existing
      throw new Error(`adoptWorktree: ${input.worktreePath} is already adopted as a task`)
    }
    const candidates = await this.worktrees.listAdoptablePaths(input.repo)
    const match = candidates.find((wt) => this.canonPath(wt.path) === target)
    if (!match) {
      throw new Error(
        `adoptWorktree: ${input.worktreePath} is not an adoptable git worktree of ${input.repo} (unknown, detached, or the main checkout)`,
      )
    }
    const branch = input.branch?.trim() || match.branch
    const title = (input.title ?? basename(match.path)).trim() || PLACEHOLDER_TASK_TITLE
    await this.ensureProject(input.repo)
    return this.store.create({
      repo: input.repo,
      title,
      branch,
      worktreePath: match.path,
      status: "backlog",
      kind: "task",
      vendor: input.vendor ?? DEFAULT_TASK_VENDOR,
    })
  }
}
