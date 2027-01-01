import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { deletionTargets, gitRepoOf, taskRepos, taskWorktreePaths } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import { isUngrouped } from "@sma1lboy/rove-core/types/task-scratch.ts"
import type { Task, TaskId } from "@sma1lboy/rove-core/types/task.ts"
import { BOT_CHAT_CONNECTOR } from "@sma1lboy/rove-daemon/daemon/contracts/bot-rows.ts"
import type { CheckpointsLeft, LostWork } from "@sma1lboy/rove-daemon/daemon/contracts/child-contracts.ts"
import { dropEmptySessionFolder, isSessionFolder } from "@sma1lboy/rove-daemon/daemon/worktree/session-folder.ts"
import { folderOf, savesCheckpoints } from "./checkpoints.ts"
import { canonPath } from "./core-helpers.ts"
import { type DirtyFinding, DirtyWorktreeError, WorktreeRemoveFailedError } from "./errors.ts"
import type { TaskIndexStore } from "./index/store.ts"
import { holdProjectPlace } from "./move-partition.ts"
import {
  type WorkspaceBackend,
  type WorkspaceRegistry,
  workspaceBackendId,
  workspaceCapabilities,
} from "./workspace/index.ts"
import type { WorktreeResidue } from "./worktree/manager-remove.ts"
import type { GitWorktreeManager } from "./worktree/manager.ts"
import type { SalvageOpts, SalvageRecord } from "./worktree/salvage.ts"

export interface TaskDeletionOpts {
  readonly force?: boolean
  readonly deleteBranch?: boolean
  readonly cascade?: boolean
}

export type TellLost = (taskId: TaskId, lost: LostWork, worktreePath: string) => void

type TellLeft = (left: CheckpointsLeft) => void

function isLeaving(task: Task): boolean {
  return task.deletion?.phase === "queued" || task.deletion?.phase === "running"
}

export class TaskDeletionCoordinator {
  private readonly pathLocks = new Map<string, Promise<void>>()
  private readonly promotedFrom = new Map<string, Task>()

  constructor(
    private readonly store: TaskIndexStore,
    private readonly worktrees: GitWorktreeManager,
    private readonly workspaces: WorkspaceRegistry,
    private readonly forgetTask: (id: TaskId) => void,
    private readonly alone: <T>(tasks: readonly Task[], job: () => Promise<T>) => Promise<T>,
    private readonly onSalvage?: (taskId: TaskId, record: SalvageRecord, repo: string) => void,
    private readonly onResidue?: (taskId: TaskId, residue: WorktreeResidue) => void,
    private readonly onBranchKept?: (taskId: TaskId, kept: { branch: string; reason: string }) => void,
    private readonly onLost?: TellLost,
  ) {}

  targets(id: TaskId | string, opts?: TaskDeletionOpts): string[] {
    return deletionTargets(this.store.list(), String(id), opts?.cascade)
  }

  async prepare(id: TaskId | string, opts?: TaskDeletionOpts, tell?: TellLeft, onLost?: TellLost): Promise<boolean> {
    const task = this.store.get(id)
    if (!task) return false
    if (isLeaving(task)) return true
    const keys = this.targets(task.id, opts).flatMap((targetId) => {
      const target = this.store.get(targetId)
      return target && workspaceCapabilities(target).ownsDirectory ? taskWorktreePaths(target).map(canonPath) : []
    })
    return this.withPathLocks([...new Set(keys)].sort(), () => this.prepareLocked(task.id, opts, tell, onLost))
  }

  private async prepareLocked(
    id: TaskId,
    opts?: TaskDeletionOpts,
    tell?: TellLeft,
    onLost?: TellLost,
  ): Promise<boolean> {
    const task = this.store.get(id)
    if (!task || isLeaving(task)) return task !== undefined

    const force = opts?.force === true
    const doomed = this.targets(task.id, opts)
      .map((targetId) => this.store.get(targetId))
      .filter((t): t is Task => t !== undefined && !isLeaving(t))
    const leaving = new Set(doomed.map((t) => String(t.id)))
    const survivors = this.store.list().filter((t) => !leaving.has(String(t.id)) && !isLeaving(t))

    const gated = new Set<string>()
    for (const target of doomed) {
      if (!workspaceCapabilities(target).ownsDirectory || !target.worktreePath) continue
      const primaryKey = canonPath(target.worktreePath)
      if (survivors.some((s) => s.worktreePath && canonPath(s.worktreePath) === primaryKey)) continue
      const repos = taskRepos(target).filter((r) => r.worktreePath)
      const found: DirtyFinding[] = []
      const backend = this.workspaces.get(workspaceBackendId(target))
      for (const r of repos) {
        const key = canonPath(r.worktreePath)
        if (gated.has(key)) continue
        gated.add(key)
        if (force) {
          const lost = await this.lossIn(r.worktreePath)
          if (lost) onLost?.(target.id, lost, r.worktreePath)
          continue
        }
        const own = r.worktreePath === target.worktreePath ? backend.dirtyPaths?.bind(backend) : undefined
        const finding = own
          ? await own(r.worktreePath).then((dirty) => (dirty.length ? { ignored: [], dirty } : null))
          : await this.probeDirty(r.worktreePath)
        if (finding) found.push({ repo: r.name, ...finding })
      }
      const [head, ...rest] = found
      if (head)
        throw new DirtyWorktreeError(
          target.id,
          head.ignored,
          head.dirty,
          repos.length > 1 ? head.repo : undefined,
          rest,
          head.lost,
        )
    }

    await this.alone(doomed, async () => {
      for (const target of doomed) {
        await holdProjectPlace(this.store, target)
        await this.store.update(target.id, {
          deletion: {
            phase: "queued",
            force,
            deleteBranch: opts?.deleteBranch === true || target.deleteBranchPending === true,
            requestedAt: new Date().toISOString(),
          },
        })
      }
      await this.transferOwnership(leaving, tell)
    })
    if (!opts?.cascade) await this.promoteChildren(task)
    return true
  }

  async begin(id: TaskId | string): Promise<boolean> {
    const task = this.store.get(id)
    if (!task || !task.deletion || task.deletion.phase === "error") return false
    if (task.deletion.phase !== "running") {
      await this.store.update(task.id, { deletion: { ...task.deletion, phase: "running" } })
    }
    return true
  }

  async finish(id: TaskId | string): Promise<void> {
    const task = this.store.get(id)
    if (!task?.deletion || task.deletion.phase !== "running") return
    const deletion = task.deletion
    const backend = this.workspaces.get(workspaceBackendId(task))
    const ownsDirectory = Boolean(task.worktreePath) && backend.capabilities.ownsDirectory
    const extras = backend.capabilities.ownsDirectory ? (task.extraRepos ?? []).filter((x) => x.worktreePath) : []
    const key = ownsDirectory ? canonPath(task.worktreePath) : null
    const keys = [...(key ? [key] : []), ...extras.map((x) => canonPath(x.worktreePath))]
    await this.withPathLocks([...new Set(keys)].sort(), async () => {
      const shared =
        key !== null &&
        this.store.list().some((t) => t.id !== task.id && t.worktreePath && canonPath(t.worktreePath) === key)
      let removing: string | undefined
      try {
        if (ownsDirectory && !shared) {
          if (extras.length > 0) removing = taskRepos(task)[0]?.name
          await this.removeWorktree(backend, task, deletion, {
            path: task.worktreePath,
            repo: gitRepoOf(task),
            branch: task.branch,
          })
        } else if (ownsDirectory && deletion.deleteBranch) await this.handBranchDeleteOn(task, key)
        for (const extra of extras) {
          removing = extra.name
          await this.removeWorktree(this.workspaces.get("git-worktree"), task, deletion, {
            path: extra.worktreePath,
            repo: extra.repo,
            branch: extra.branch,
          })
          const current = this.store.get(task.id)?.extraRepos ?? []
          await this.store.update(task.id, {
            extraRepos: current.map((x) => (x.name === extra.name ? { ...x, worktreePath: "" } : x)),
          })
        }
      } catch (cause) {
        const failure = new WorktreeRemoveFailedError(
          task.id,
          removing ? new Error(`${removing}: ${errorMessage(cause)}`, { cause }) : cause,
        )
        await this.store.update(task.id, {
          deletion: { ...deletion, phase: "error", error: errorMessage(failure) },
        })
        throw failure
      }
      if (task.kind === "task" || task.keepsCheckpoints) await this.dropCheckpoints(task)
      await this.store.remove(task.id)
      this.forgetTask(task.id)
      if (isSessionFolder(task.worktreePath) && this.othersIn(task).length === 0)
        await dropEmptySessionFolder(task.worktreePath)
    })
  }

  async deleteNow(id: TaskId | string, opts?: TaskDeletionOpts): Promise<void> {
    const targets = this.targets(id, opts)
    if (!(await this.prepare(id, opts))) return
    let failure: unknown
    for (const target of targets) {
      try {
        if (await this.begin(target)) await this.finish(target)
      } catch (err) {
        failure ??= err
      }
    }
    if (failure) throw failure
  }

  private async dropCheckpoints(task: Task): Promise<void> {
    if (this.othersIn(task).some((t) => !isLeaving(t))) return
    try {
      await this.worktrees.deleteTaskCheckpoints(gitRepoOf(task), String(task.id))
    } catch {}
  }

  private async probeDirty(path: string): Promise<Omit<DirtyFinding, "repo"> | null> {
    const { dirty, ignored } = await this.worktrees.pendingWork(path).catch(() => ({ dirty: [], ignored: [] }))
    const pending = dirty.length > 0 || ignored.length > 0
    const lost = await this.lossIn(path, { onlyCommits: !pending })
    return pending || lost ? { ignored, dirty, lost } : null
  }

  private lossIn = async (path: string, opts?: SalvageOpts): Promise<LostWork | null> => {
    try {
      return await this.worktrees.lossOnRemoval(path, opts)
    } catch {
      return null
    }
  }

  private async removeWorktree(
    backend: WorkspaceBackend,
    task: Task,
    deletion: NonNullable<Task["deletion"]>,
    target: { readonly path: string; readonly repo: string; readonly branch: string },
  ): Promise<void> {
    await backend.dispose(target, {
      force: deletion.force,
      deleteBranch: deletion.deleteBranch === true,
      onSalvage: (record) => {
        if (record) this.onSalvage?.(task.id, record, target.repo)
      },
      onAnchor: (record) => {
        if (record) this.onSalvage?.(task.id, record, target.repo)
      },
      onLost: (lost) => this.onLost?.(task.id, lost, target.path),
      onResidue: (residue) => this.onResidue?.(task.id, residue),
      onBranchKept: (kept) => this.onBranchKept?.(task.id, kept),
    })
  }

  private async handBranchDeleteOn(leaving: Task, key: string | null): Promise<void> {
    const holder = this.store
      .list()
      .find((t) => t.id !== leaving.id && t.worktreePath && canonPath(t.worktreePath) === key)
    if (holder && isLeaving(holder)) {
      await this.store.update(holder.id, { deletion: { ...holder.deletion!, deleteBranch: true } })
    } else if (holder) await this.store.update(holder.id, { deleteBranchPending: true })
    this.onBranchKept?.(leaving.id, { branch: leaving.branch, reason: "another task still uses this branch" })
  }

  private async transferOwnership(leaving: ReadonlySet<string>, tell?: TellLeft): Promise<void> {
    for (const ownerId of leaving) {
      const remaining = this.store
        .list()
        .filter((t) => t.sharesWorkspaceOf === ownerId && !leaving.has(String(t.id)) && !isLeaving(t))
      const [heir, ...rest] = remaining
      if (!heir) {
        await this.leaveCheckpoints(ownerId, leaving, tell)
        continue
      }
      const owner = this.store.get(ownerId)
      const extraRepos = owner?.extraRepos
      await this.store.update(heir.id, {
        sharesWorkspaceOf: undefined,
        ...(extraRepos ? { extraRepos } : {}),
        ...(owner?.workspace && !heir.workspace ? { workspace: owner.workspace } : {}),
      })
      if (extraRepos) await this.store.update(ownerId, { extraRepos: undefined })
      for (const sharer of rest) await this.store.update(sharer.id, { sharesWorkspaceOf: heir.id })
      await this.moveCheckpoints(ownerId, String(heir.id), tell)
    }
  }

  private othersIn(task: Task): Task[] {
    const folder = folderOf(task)
    return this.store.list().filter((t) => {
      const at = t.id === task.id ? null : folderOf(t)
      return folder !== null && at?.on === folder.on && at.path === folder.path
    })
  }

  private async leaveCheckpoints(ownerId: string, leaving: ReadonlySet<string>, tell?: TellLeft): Promise<void> {
    const owner = this.store.get(ownerId)
    if (!owner || owner.sharesWorkspaceOf || !savesCheckpoints(owner)) return
    const next = this.othersIn(owner).find((t) => !leaving.has(String(t.id)) && !isLeaving(t) && !t.sharesWorkspaceOf)
    if (!next) return
    await this.store.update(next.id, { keepsCheckpoints: true })
    await this.moveCheckpoints(ownerId, String(next.id), tell)
  }

  private async moveCheckpoints(fromId: string, toId: string, tell?: TellLeft): Promise<void> {
    const owner = this.store.get(fromId)
    if (!owner || (owner.kind !== "task" && !owner.keepsCheckpoints)) return
    let count: number | null = null
    try {
      count = await this.worktrees.moveTaskCheckpoints(gitRepoOf(owner), fromId, toId)
    } catch {}
    if (count !== 0) tell?.({ taskId: fromId, to: toId, count })
  }

  async promoteChildrenOf(id: TaskId | string): Promise<void> {
    const task = this.store.get(id)
    if (!task) return
    const moving = this.store.list().filter((t) => t.parentTaskId === task.id && t.connector !== BOT_CHAT_CONNECTOR)
    for (const child of moving) this.promotedFrom.set(child.id, child)
    await this.promoteChildren(task, moving)
  }

  async adoptChildren(id: TaskId | string, childIds: readonly string[]): Promise<void> {
    const parent = this.store.get(id)
    if (!parent) return
    for (const childId of childIds) {
      const child = this.store.get(childId)
      const was = this.promotedFrom.get(childId)
      if (!child || child.deletion || was?.parentTaskId !== parent.id) continue
      this.promotedFrom.delete(childId)
      if (child.parentTaskId === parent.parentTaskId && child.repo === was.repo)
        await this.store.update(child.id, { parentTaskId: parent.id, noProject: was.noProject })
    }
  }

  private async promoteChildren(
    deleted: Task,
    children = this.store.list().filter((t) => t.parentTaskId === deleted.id),
  ): Promise<void> {
    const ungrouped = isUngrouped(deleted)
    for (const child of children) {
      const keep = ungrouped && child.kind === "dir" ? { noProject: true } : {}
      await this.store.update(child.id, { parentTaskId: deleted.parentTaskId, ...keep })
    }
  }

  private async withPathLocks<T>(keys: readonly string[], fn: () => Promise<T>): Promise<T> {
    const [first, ...rest] = keys
    if (first === undefined) return fn()
    return this.withPathLock(first, () => this.withPathLocks(rest, fn))
  }

  private async withPathLock<T>(key: string | null, fn: () => Promise<T>): Promise<T> {
    if (key === null) return fn()
    const previous = this.pathLocks.get(key) ?? Promise.resolve()
    let release!: () => void
    const turn = new Promise<void>((resolve) => {
      release = resolve
    })
    const tail = previous.then(() => turn)
    this.pathLocks.set(key, tail)
    await previous
    try {
      return await fn()
    } finally {
      release()
      if (this.pathLocks.get(key) === tail) this.pathLocks.delete(key)
    }
  }
}
