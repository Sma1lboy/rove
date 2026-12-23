import { realpathSync } from "node:fs"
import type { Task, TaskId } from "@sma1lboy/rove-core/types/task.ts"
import { CheckpointQueue } from "@sma1lboy/rove-daemon/daemon/checkpoints/checkpoint-queue.ts"
import type {
  CheckpointOrchestrator,
  RewindRequest,
  TakeCheckpointOpts,
} from "@sma1lboy/rove-daemon/daemon/contracts/checkpoint-contracts.ts"
import { logDaemonError } from "@sma1lboy/rove-daemon/daemon/infra/crash-log.ts"
import { pathWithin } from "@sma1lboy/rove-daemon/path-identity.ts"
import { gitRepoOf } from "@sma1lboy/rove-daemon/task-tree.ts"
import { workspaceBackendId, workspaceCapabilities } from "@sma1lboy/rove-daemon/workspace.ts"
import { isRemoteRepoKey } from "../state/repos/repos.ts"
import type { TaskIndexStore } from "./index/store.ts"
import type { WorkspaceCheckpointer, WorkspaceRegistry } from "./workspace/index.ts"
import type { GitWorktreeManager } from "./worktree/manager.ts"

export const savesCheckpoints = (task: Task): boolean =>
  workspaceCapabilities(task).checkpoint || task.keepsCheckpoints === true

export function folderOf(task: Task): { readonly on: string; readonly path: string } | null {
  if (!task.worktreePath) return null
  const repo = gitRepoOf(task)
  if (isRemoteRepoKey(repo)) return { on: repo, path: task.worktreePath }
  try {
    return { on: "", path: realpathSync(task.worktreePath) }
  } catch {
    return { on: "", path: task.worktreePath }
  }
}

export class WorkspaceCheckpoints implements CheckpointOrchestrator {
  private readonly folders = new CheckpointQueue()

  constructor(
    private readonly store: Pick<TaskIndexStore, "get" | "list">,
    private readonly worktrees: Pick<
      GitWorktreeManager,
      "pathExists" | "takeCheckpoint" | "listCheckpoints" | "planRewind" | "rewindToCheckpoint" | "settleRewinds"
    >,
    private readonly workspaces: Pick<WorkspaceRegistry, "get">,
    private readonly requireTask: (id: TaskId | string) => Task,
  ) {}

  private workspaceOwner(id: TaskId | string): Task {
    const task = this.requireTask(id)
    if (task.sharesWorkspaceOf) return this.store.get(task.sharesWorkspaceOf) ?? task
    const folder = task.deletion ? null : folderOf(task)
    if (!folder) return task
    const own = savesCheckpoints(task)
    const holding = this.store.list().flatMap((other) => {
      if (other.sharesWorkspaceOf || other.deletion || !savesCheckpoints(other)) return []
      const root = folderOf(other)
      const inside = root?.on === folder.on ? pathWithin(root.path, folder.path) : null
      return inside === "" || (inside && !own) ? [{ other, inside }] : []
    })
    return holding.sort((a, b) => a.inside.length - b.inside.length)[0]?.other ?? task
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
  ): Promise<T> {
    return this.alone([this.workspaceOwner(id)], async () => job(await this.target(id)))
  }

  checkpointScope(id: TaskId | string): { ownerId: string; sharerIds: string[] } {
    const owner = this.workspaceOwner(id)
    const sharers = this.store
      .list()
      .filter((t) => !t.deletion && t.id !== owner.id && this.workspaceOwner(t.id).id === owner.id)
    return { ownerId: String(owner.id), sharerIds: [String(owner.id), ...sharers.map((t) => String(t.id))] }
  }

  canCheckpoint(id: TaskId | string): boolean {
    if (!this.store.get(id)) return false
    const owner = this.workspaceOwner(id)
    return savesCheckpoints(owner) && !owner.deletion && owner.worktreePath !== ""
  }

  private async target(id: TaskId | string): Promise<{ dir: string; via: WorkspaceCheckpointer }> {
    const owner = this.workspaceOwner(id)
    const own = this.canCheckpoint(id) ? this.workspaces.get(workspaceBackendId(owner)).checkpoints : undefined
    const dir = owner.worktreePath
    const on = this.canCheckpoint(id) ? folderOf(owner)?.on : undefined
    if (!this.canCheckpoint(id) || !(await this.worktrees.pathExists(own ? dir : `${dir}/.git`))) {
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
    return this.using(id, ({ dir, via }) => via.take(dir, opts))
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
    return backend.exportBranch({ path: owner.worktreePath, repo: gitRepoOf(owner), branch: owner.branch })
  }
}
