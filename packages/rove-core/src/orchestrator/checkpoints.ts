import { realpathSync } from "node:fs"
import type { Task, TaskId } from "@sma1lboy/rove-core/types/task.ts"
import { CheckpointQueue } from "@sma1lboy/rove-daemon/daemon/checkpoints/checkpoint-queue.ts"
import type {
  CheckpointOrchestrator,
  FolderLookup,
  RewindRequest,
  TakeCheckpointOpts,
} from "@sma1lboy/rove-daemon/daemon/contracts/checkpoint-contracts.ts"
import { logDaemonError } from "@sma1lboy/rove-daemon/daemon/infra/crash-log.ts"
import { pathIdentity } from "@sma1lboy/rove-daemon/path-identity.ts"
import { gitRepoOf } from "@sma1lboy/rove-daemon/task-tree.ts"
import { workspaceBackendId, workspaceCapabilities } from "@sma1lboy/rove-daemon/workspace.ts"
import { isRemoteRepoKey } from "../state/repos/repos.ts"
import type { TaskIndexStore } from "./index/store.ts"
import type { WorkspaceCheckpointer, WorkspaceRegistry, WorkspaceRemount } from "./workspace/index.ts"
import type { GitWorktreeManager } from "./worktree/manager.ts"

export const savesCheckpoints = (task: Task): boolean =>
  workspaceCapabilities(task).checkpoint || task.keepsCheckpoints === true

interface Folder {
  readonly on: string
  readonly path: string
  readonly missing?: true
}

export function folderOf(task: Task): Folder | null {
  if (!task.worktreePath) return null
  const repo = gitRepoOf(task)
  if (isRemoteRepoKey(repo)) return { on: repo, path: task.worktreePath }
  try {
    return { on: "", path: realpathSync(task.worktreePath) }
  } catch {
    return { on: "", path: task.worktreePath, missing: true }
  }
}

const FOLDERS_KEPT_MS = 1_000

const keyOf = (on: string, at: string) => `${on}\n${at}`

type KeyedFolder = Folder & { readonly key: string }

const seenFolders = () => ({
  at: Date.now(),
  byPath: new Map<string, KeyedFolder>(),
  byTask: new WeakMap<Task, KeyedFolder>(),
})

export class WorkspaceCheckpoints implements CheckpointOrchestrator {
  private readonly folders = new CheckpointQueue()
  private lookedUp = seenFolders()
  private readonly unreported = new Map<TaskId, WorkspaceRemount>()

  constructor(
    private readonly store: Pick<TaskIndexStore, "get" | "list">,
    private readonly worktrees: Pick<
      GitWorktreeManager,
      "pathExists" | "takeCheckpoint" | "listCheckpoints" | "planRewind" | "rewindToCheckpoint" | "settleRewinds"
    >,
    private readonly workspaces: Pick<WorkspaceRegistry, "get">,
    private readonly requireTask: (id: TaskId | string) => Task,
  ) {}

  private recentFolders(): ReturnType<typeof seenFolders> {
    const age = Date.now() - this.lookedUp.at
    if (age < 0 || age >= FOLDERS_KEPT_MS) this.lookedUp = seenFolders()
    return this.lookedUp
  }

  private ownerFinder({ recent }: FolderLookup = {}): (task: Task) => Task {
    const seen = recent ? this.recentFolders() : seenFolders()
    const missing = new Map<string, KeyedFolder>()
    const folder = (task: Task): KeyedFolder | null => {
      const known = seen.byTask.get(task)
      if (known || !task.worktreePath) return known ?? null
      const path = keyOf(gitRepoOf(task), task.worktreePath)
      let at = seen.byPath.get(path) ?? missing.get(path)
      if (!at) {
        const found = folderOf(task) as Folder
        const real = pathIdentity(found.path)
        at = { ...found, path: real, key: keyOf(found.on, real) }
        if (at.missing) missing.set(path, at)
        else seen.byPath.set(path, at)
      }
      if (!at.missing) seen.byTask.set(task, at)
      return at
    }
    let holders: Map<string, Task> | undefined
    const holding = () => {
      const byFolder = new Map<string, Task>()
      for (const other of this.store.list()) {
        if (other.sharesWorkspaceOf || other.deletion || !savesCheckpoints(other)) continue
        const root = folder(other)
        if (root && !byFolder.has(root.key)) byFolder.set(root.key, other)
      }
      return byFolder
    }
    const above = (own: KeyedFolder, held: ReadonlyMap<string, Task>): Task | undefined => {
      for (let cut = own.path.lastIndexOf("/"); cut >= 0; cut = cut > 0 ? own.path.lastIndexOf("/", cut - 1) : -1) {
        const found =
          held.get(keyOf(own.on, own.path.slice(0, cut))) ?? held.get(keyOf(own.on, own.path.slice(0, cut + 1)))
        if (found) return found
      }
      return undefined
    }
    const nearest = new Map<string, Task | undefined>()
    return (task) => {
      if (task.sharesWorkspaceOf) return this.store.get(task.sharesWorkspaceOf) ?? task
      const own = task.deletion ? null : folder(task)
      if (!own) return task
      holders ??= holding()
      const exact = holders.get(own.key)
      if (exact || savesCheckpoints(task)) return exact ?? task
      if (!nearest.has(own.key)) nearest.set(own.key, above(own, holders))
      return nearest.get(own.key) ?? task
    }
  }

  private workspaceOwner(id: TaskId | string, lookup?: FolderLookup): Task {
    return this.ownerFinder(lookup)(this.requireTask(id))
  }

  async alone<T>(tasks: readonly Task[], job: () => Promise<T>): Promise<T> {
    const keys = tasks.flatMap((task) => {
      const folder = folderOf(task)
      return folder ? [`${folder.on}:${folder.path}`] : []
    })
    const inTurn = [...new Set(keys)].sort()
    return inTurn.reduceRight<() => Promise<T>>((next, key) => () => this.folders.run(key, next), job)()
  }

  private async using<T>(
    id: TaskId | string,
    job: (at: { readonly dir: string; readonly via: WorkspaceCheckpointer }) => Promise<T>,
    lookup?: FolderLookup,
  ): Promise<T> {
    return this.alone([this.workspaceOwner(id, lookup)], async () => job(await this.target(id, lookup)))
  }

  checkpointScope(id: TaskId | string, lookup?: FolderLookup): { ownerId: string; sharerIds: string[] } {
    const ownerOf = this.ownerFinder(lookup)
    const owner = ownerOf(this.requireTask(id))
    const sharers = this.store.list().filter((t) => !t.deletion && t.id !== owner.id && ownerOf(t).id === owner.id)
    return { ownerId: String(owner.id), sharerIds: [String(owner.id), ...sharers.map((t) => String(t.id))] }
  }

  canCheckpoint(id: TaskId | string, lookup?: FolderLookup): boolean {
    const task = this.store.get(id)
    if (!task) return false
    if (savesCheckpoints(task) && !task.sharesWorkspaceOf && !task.deletion && task.worktreePath) return true
    const owner = this.workspaceOwner(id, lookup)
    return savesCheckpoints(owner) && !owner.deletion && owner.worktreePath !== ""
  }

  private async mountOwner(owner: Task): Promise<void> {
    if (!owner.worktreePath || owner.deletion) return
    const back = await this.workspaces.get(workspaceBackendId(owner)).remount?.(owner.worktreePath)
    if (back) this.unreported.set(owner.id, back)
  }

  async ensureMounted(id: TaskId | string): Promise<void> {
    await this.mountOwner(this.workspaceOwner(id))
  }

  async remountWorkspace(id: TaskId | string): Promise<WorkspaceRemount | null> {
    const owner = this.workspaceOwner(id)
    await this.mountOwner(owner)
    const back = this.unreported.get(owner.id) ?? null
    this.unreported.delete(owner.id)
    return back
  }

  private async target(
    id: TaskId | string,
    lookup?: FolderLookup,
  ): Promise<{ dir: string; via: WorkspaceCheckpointer }> {
    const owner = this.workspaceOwner(id, lookup)
    await this.mountOwner(owner)
    const can = savesCheckpoints(owner) && !owner.deletion && owner.worktreePath !== ""
    const own = can ? this.workspaces.get(workspaceBackendId(owner)).checkpoints : undefined
    const dir = owner.worktreePath
    const on = can ? folderOf(owner)?.on : undefined
    if (!can || !(await this.worktrees.pathExists(own ? dir : `${dir}/.git`))) {
      if (on)
        throw new Error(`CHECKPOINT_REFUSED: nothing was changed: ${on} did not answer, or ${dir} is gone from it`)
      throw new Error(
        `NOT_CHECKPOINTABLE: ${owner.kind === "task" ? "the task has no workspace on disk" : `a ${owner.kind} task works in your own checkout`}`,
      )
    }
    const ownerId = String(owner.id)
    const via: WorkspaceCheckpointer = own ?? {
      take: (d, opts) => this.worktrees.takeCheckpoint(d, ownerId, opts),
      list: (d) => this.worktrees.listCheckpoints(d, ownerId),
      plan: (d, req) => this.worktrees.planRewind(d, ownerId, req),
      rewind: (d, req) => this.worktrees.rewindToCheckpoint(d, ownerId, req),
    }
    return { dir, via }
  }

  async settleRewinds(): Promise<void> {
    for (const task of this.store.list()) {
      if (task.sharesWorkspaceOf || task.deletion || !savesCheckpoints(task) || folderOf(task)?.on !== "") continue
      const settled = this.alone([task], () => this.worktrees.settleRewinds(task.worktreePath))
      await settled.catch((err: unknown) => logDaemonError(`unfinished rewind in ${task.worktreePath}`, err))
    }
  }

  async takeCheckpoint(id: TaskId | string, opts?: TakeCheckpointOpts) {
    return this.using(id, ({ dir, via }) => via.take(dir, opts), { recent: opts?.kind !== undefined })
  }

  async listCheckpoints(id: TaskId | string) {
    return this.using(id, ({ dir, via }) => via.list(dir))
  }

  async planRewind(id: TaskId | string, req: RewindRequest) {
    return this.using(id, async ({ dir, via }) => {
      if (!via.plan) throw new Error("REWIND_UNSUPPORTED: this workspace can only go back as a whole")
      return via.plan(dir, req)
    })
  }

  async rewindToCheckpoint(id: TaskId | string, req: number | RewindRequest) {
    return this.using(id, ({ dir, via }) => via.rewind(dir, typeof req === "number" ? { to: req } : req))
  }

  async exportBranch(id: TaskId | string): Promise<{ branch: string; commit: string }> {
    const owner = this.workspaceOwner(id)
    const backend = this.workspaces.get(workspaceBackendId(owner))
    if (!backend.exportBranch || !owner.worktreePath) {
      throw new Error("EXPORT_UNSUPPORTED: the task's branch is already in its repo (or it has no workspace yet)")
    }
    await this.ensureMounted(id)
    return backend.exportBranch({ path: owner.worktreePath, repo: gitRepoOf(owner), branch: owner.branch })
  }
}
