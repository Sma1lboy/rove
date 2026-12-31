import { type ReadableState, type StateCell, createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { gitRepoOf, pickRepos } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import { PLACEHOLDER_TASK_TITLE } from "@sma1lboy/rove-core/orchestrator/title.ts"
import type {
  Task,
  TaskId,
  TaskPRStatus,
  TaskStatus,
  TaskWorkerReport,
  VendorId,
} from "@sma1lboy/rove-core/types/task.ts"
import type {
  FolderLookup,
  RewindRequest,
  TakeCheckpointOpts,
} from "@sma1lboy/rove-daemon/daemon/contracts/checkpoint-contracts.ts"
import type { CheckpointsLeft, MigratedChildInput } from "@sma1lboy/rove-daemon/daemon/contracts/child-contracts.ts"
import type {
  LandPreflightResult,
  ReparentResult,
  TaskPtyAlias,
} from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { samePath } from "@sma1lboy/rove-daemon/path-identity.ts"
import { readLastActiveTaskId, writeLastActiveTaskId } from "../state/sidebar/last-active.ts"
import { isUngrouped } from "../types/task-scratch.ts"
import type { AdoptableWorktree } from "../types/worktree.ts"
import { WorkspaceCheckpoints } from "./checkpoints.ts"
import { type OpenDirectoryTaskInput, openDirectoryTaskRow } from "./core-create.ts"
import { canonPath } from "./core-helpers.ts"
import type { CreateTaskInput } from "./create-task-input.ts"
import { TaskDeletingError, requireTask } from "./errors.ts"
import { createOrForkTask } from "./fork-task.ts"
import type { TaskIndexStore, TaskIndexUnsubscribe } from "./index/store.ts"
import { landPreflightAll } from "./land-multi.ts"
import { landPreflight } from "./land-preflight.ts"
import { landRouted, sharesPath } from "./land-routed.ts"
import { type LandResult, type LandTaskOpts, assertOwnsBranch } from "./land.ts"
import { createMigratedChildRow, setPtyAliasRow } from "./migrated-child.ts"
import { type MoveProjectResult, moveTaskToProjectRow } from "./move-project.ts"
import { ProjectCoordinator } from "./projects.ts"
import { type SpawnChildInput, type SpawnChildResult, spawnChildTaskRow } from "./spawn-child.ts"
import { TaskDeletionCoordinator, type TaskDeletionOpts, type TellLost } from "./task-deletion.ts"
import { TaskEditor } from "./task-editor.ts"
import {
  type WorkspaceRegistry,
  createWorkspaceRegistry,
  workspaceBackendId,
  workspaceCapabilities,
} from "./workspace/index.ts"
import { WorktreeCoordinator } from "./worktree-coordinator.ts"
import { landOutlook } from "./worktree/land-outlook.ts"
import type { GitWorktreeManager } from "./worktree/manager.ts"

export type { CreateTaskInput } from "./create-task-input.ts"

export type Unsubscribe = () => void
export type TaskListListener = (snapshot: readonly Task[]) => void

export interface OrchestratorDeps {
  readonly store: TaskIndexStore
  readonly worktrees: GitWorktreeManager
  readonly workspaces?: WorkspaceRegistry
  readonly onSalvage?: (
    taskId: TaskId,
    salvage: { readonly ref: string; readonly commit: string; readonly uncaptured: readonly string[] },
    repo: string,
  ) => void
  readonly onWorktreeResidue?: (taskId: TaskId, residue: { readonly path: string; readonly reason: string }) => void
  readonly onBranchKept?: (taskId: TaskId, kept: { readonly branch: string; readonly reason: string }) => void
  readonly onLost?: TellLost
  readonly tearDownSession?: (taskId: TaskId | string) => Promise<void>
}

export { PLACEHOLDER_TASK_TITLE }

export class Orchestrator {
  private readonly store: TaskIndexStore
  private readonly worktrees: GitWorktreeManager
  private readonly workspaces: WorkspaceRegistry
  private readonly checkpoints: WorkspaceCheckpoints
  private readonly worktreeCoordinator: WorktreeCoordinator
  private readonly editor: TaskEditor
  private readonly deletions: TaskDeletionCoordinator
  private readonly tasksAcc: StateCell<Task[]>
  private readonly activeTaskAcc: StateCell<string | null>
  private readonly unsubscribeStore: TaskIndexUnsubscribe
  private readonly projects = new ProjectCoordinator()
  private readonly tearDownSession?: (taskId: TaskId | string) => Promise<void>

  constructor(deps: OrchestratorDeps) {
    this.store = deps.store
    this.worktrees = deps.worktrees
    this.workspaces = deps.workspaces ?? createWorkspaceRegistry(this.worktrees)
    this.checkpoints = new WorkspaceCheckpoints(this.store, this.worktrees, this.workspaces, (id) =>
      this.requireTask(id),
    )
    this.tearDownSession = deps.tearDownSession
    this.worktreeCoordinator = new WorktreeCoordinator(
      this.store,
      this.worktrees,
      this.workspaces,
      canonPath,
      async (repo) => this.projects.ensureIfEligible(repo),
    )
    this.editor = new TaskEditor(this.store, this.worktrees)
    this.deletions = new TaskDeletionCoordinator(
      this.store,
      this.worktrees,
      this.workspaces,
      (id) => this.worktreeCoordinator.forget(id),
      (tasks, job) => this.checkpoints.alone(tasks, job),
      deps.onSalvage,
      deps.onWorktreeResidue,
      deps.onBranchKept,
      deps.onLost,
    )
    this.tasksAcc = createStateCell<Task[]>(this.store.list())
    const persistedFocus = readLastActiveTaskId()
    const restored = persistedFocus ? this.store.get(persistedFocus) : undefined
    this.activeTaskAcc = createStateCell<string | null>(restored && !restored.archived ? persistedFocus : null)
    this.unsubscribeStore = this.store.subscribe((snapshot) => {
      this.tasksAcc.set(snapshot.slice())
    })
  }

  async init(): Promise<void> {}

  activeTaskSignal(): ReadableState<string | null> {
    return this.activeTaskAcc
  }

  async setActiveTask(id: TaskId | string | null): Promise<void> {
    const next = id === null ? null : String(id)
    if (next && this.store.get(next)?.deletion) throw new TaskDeletingError(next)
    this.activeTaskAcc.set(next)
    if (next && this.store.get(next)) {
      writeLastActiveTaskId(next)
    }
  }

  tasksSignal(): ReadableState<Task[]> {
    return this.tasksAcc
  }

  subscribeTasks(listener: TaskListListener): Unsubscribe {
    return this.store.subscribe(listener)
  }

  dispose(): void {
    this.unsubscribeStore()
  }

  listTasks(): Task[] {
    return this.store.list()
  }

  getTask(id: TaskId | string): Task | undefined {
    return this.store.get(id)
  }

  createTask = (input: CreateTaskInput): Promise<Task> =>
    createOrForkTask(
      {
        store: this.store,
        projects: this.projects,
        claimWorktreeName: (repo, name) => this.worktreeCoordinator.claimWorktreeName(repo, name),
        ensureWorktree: (id) => this.ensureWorktree(id),
        cloneInto: (child, parentPath) => this.worktreeCoordinator.ensure(child, undefined, parentPath),
        workspaces: this.workspaces,
        listCheckpoints: (id) => this.listCheckpoints(id),
        ownerOf: (id) => this.checkpoints.checkpointScope(id).ownerId,
        layOut: (dir, checkpoint) => this.worktrees.layOut(dir, checkpoint),
      },
      input,
    )

  openDirectoryTask = (input: OpenDirectoryTaskInput): Promise<Task> =>
    openDirectoryTaskRow({ store: this.store }, input)

  moveTaskToProject = (id: TaskId | string, repo: string | null): Promise<MoveProjectResult> =>
    moveTaskToProjectRow({ store: this.store, ensureProject: (target) => this.ensureProject(target) }, id, repo)

  spawnChildTask = (input: SpawnChildInput): Promise<SpawnChildResult> =>
    spawnChildTaskRow(
      {
        store: this.store,
        worktrees: this.worktrees,
        createTask: this.createTask,
        ensureWorktree: (id) => this.ensureWorktree(id),
      },
      input,
    )

  createMigratedChild = (input: MigratedChildInput): Promise<Task> =>
    createMigratedChildRow({ store: this.store }, input)

  setPtyAlias = (id: TaskId | string, alias: TaskPtyAlias | null): Promise<void> =>
    setPtyAliasRow({ store: this.store }, String(id), alias)

  async ensureProject(repo: string): Promise<string> {
    return this.projects.ensure(repo)
  }

  async ensureWorktree(id: TaskId | string, opts?: { onProgress?: (percent: number) => void }): Promise<string> {
    const task = this.requireTask(id)
    if (task.deletion) throw new TaskDeletingError(String(task.id))
    if (!workspaceCapabilities(task).ownsDirectory) {
      const borrowed = await this.workspaces.get(workspaceBackendId(task)).materialize({
        repo: task.repo,
        slug: "",
        branch: task.branch,
        ...(task.kind === "dir" ? { path: task.worktreePath } : {}),
      })
      return borrowed.path
    }
    const owner = task.sharesWorkspaceOf ? this.store.get(task.sharesWorkspaceOf) : undefined
    if (owner) {
      const path = await this.ensureWorktree(owner.id, opts)
      if (path !== task.worktreePath || owner.branch !== task.branch) {
        await this.store.update(task.id, { worktreePath: path, branch: owner.branch, worktreeRemoved: undefined })
      }
      return path
    }
    const making = this.worktreeCoordinator.beingMade(task.id)
    if (making) return making
    if (task.worktreePath) {
      await this.checkpoints.ensureMounted(task.id)
      if (await this.worktreeCoordinator.standsAt(task)) {
        return task.extraRepos?.length ? this.worktreeCoordinator.ensure(task, opts?.onProgress) : task.worktreePath
      }
      await this.worktrees.forgetMissing(gitRepoOf(task), task.worktreePath)
      return this.worktreeCoordinator.ensure(this.worktreeCoordinator.toRemake(task), opts?.onProgress)
    }
    return this.worktreeCoordinator.ensure(task, opts?.onProgress)
  }

  canCheckpoint = (id: TaskId | string, lookup?: FolderLookup): boolean => this.checkpoints.canCheckpoint(id, lookup)
  checkpointScope = (id: TaskId | string, lookup?: FolderLookup) => this.checkpoints.checkpointScope(id, lookup)
  takeCheckpoint = (id: TaskId | string, opts?: TakeCheckpointOpts) => this.checkpoints.takeCheckpoint(id, opts)
  listCheckpoints = (id: TaskId | string) => this.checkpoints.listCheckpoints(id)
  planRewind = (id: TaskId | string, req: RewindRequest) => this.checkpoints.planRewind(id, req)
  rewindToCheckpoint = (id: TaskId | string, req: number | RewindRequest) =>
    this.checkpoints.rewindToCheckpoint(id, req)
  settleRewinds = () => this.checkpoints.settleRewinds()
  exportBranch = (id: TaskId | string) => this.checkpoints.exportBranch(id)
  remountWorkspace = (id: TaskId | string) => this.checkpoints.remountWorkspace(id)

  async clearWorktreePath(id: TaskId | string): Promise<void> {
    const task = this.store.get(id)
    if (!task || !task.worktreePath) return
    if (!workspaceCapabilities(task).ownsDirectory) return
    const gone = canonPath(task.worktreePath)
    for (const holder of this.store.list()) {
      if (holder.kind !== "task" || !holder.worktreePath || canonPath(holder.worktreePath) !== gone) continue
      await this.store.update(holder.id, { worktreePath: "", worktreeRemoved: true })
      this.worktreeCoordinator.forget(holder.id)
    }
  }

  setTitle = (...args: Parameters<TaskEditor["setTitle"]>): Promise<void> => this.editor.setTitle(...args)
  setBranch = (id: TaskId | string, branch: string, onPhase?: (name: string) => void): Promise<void> =>
    this.editor.setBranch(id, branch, onPhase)
  observeLanguage = (id: TaskId | string, text: string): Promise<void> => this.editor.observeLanguage(id, text)
  setVendor = (id: TaskId | string, vendor: VendorId, effort?: string, model?: string): Promise<void> =>
    this.editor.setVendor(id, vendor, effort, model)
  setCommand = (id: TaskId | string, command: string, vendor?: VendorId): Promise<void> =>
    this.editor.setCommand(id, command, vendor)
  setPinned = (id: TaskId | string, pinned?: boolean): Promise<void> => this.editor.setPinned(id, pinned)
  setKept = (id: TaskId | string, kept: boolean): Promise<void> => this.editor.setKept(id, kept)
  setGroup = (id: TaskId | string, group: { id: string; title: string } | null): Promise<void> =>
    this.editor.setGroup(id, group)
  setConnector = (id: TaskId | string, connector: string | null): Promise<void> =>
    this.editor.setConnector(id, connector)
  updateNotes = (id: TaskId | string, edit: Parameters<TaskEditor["updateNotes"]>[1]) =>
    this.editor.updateNotes(id, edit)
  setParent = async (id: TaskId | string, parentId: string | null, replyTab?: string): Promise<ReparentResult> => {
    const result = await this.editor.setParent(id, parentId, replyTab)
    const task = this.store.get(id)
    if (parentId === null && task && !isUngrouped(task)) this.projects.ensureIfEligible(task.repo, "explicit")
    return result
  }
  setArchived = (id: TaskId | string, archived: boolean): Promise<void> => this.editor.setArchived(id, archived)
  promoteChildren = (id: TaskId | string): Promise<void> => this.deletions.promoteChildrenOf(id)
  adoptChildren = (id: TaskId | string, childIds: readonly string[]): Promise<void> =>
    this.deletions.adoptChildren(id, childIds)
  setWorktreeOnly = (id: TaskId | string, on: boolean): Promise<void> => this.editor.setWorktreeOnly(id, on)
  setRequireReport = (id: TaskId | string, required: boolean): Promise<void> =>
    this.editor.setRequireReport(id, required)
  moveTask = (id: TaskId | string, delta: -1 | 1): Promise<void> => this.editor.moveTask(id, delta)
  moveTaskToTop = (id: TaskId | string): Promise<void> => this.editor.moveTaskToTop(id)
  moveProject = (repo: string, target: string, side: "before" | "after"): Promise<void> =>
    this.editor.moveProject(repo, target, side)
  setStatus = (id: TaskId | string, status: TaskStatus): Promise<void> => this.editor.setStatus(id, status)

  setWorkerReport = (id: TaskId | string, report: Omit<TaskWorkerReport, "at">): Promise<void> =>
    this.editor.setWorkerReport(id, report)
  setProgress = (id: TaskId | string, note: string | null): Promise<void> => this.editor.setProgress(id, note)
  setPRStatus = (id: TaskId | string, prStatus: TaskPRStatus | null, repoName?: string): Promise<void> =>
    this.editor.setPRStatus(id, prStatus, repoName)
  addSessionPr = (id: TaskId | string, url: string): Promise<void> => this.editor.addSessionPr(id, url)
  setSessionPrStatus = (id: TaskId | string, url: string, status: TaskPRStatus): Promise<void> =>
    this.editor.setSessionPrStatus(id, url, status)
  setLinkedWorkItem = (id: TaskId | string, item: NonNullable<Task["linkedWorkItem"]> | null): Promise<void> =>
    this.editor.setLinkedWorkItem(id, item)
  setQuotaResume = (id: TaskId | string, state: NonNullable<Task["quotaResume"]> | null): Promise<void> =>
    this.editor.setQuotaResume(id, state)
  setScheduledStart = (id: TaskId | string, state: NonNullable<Task["scheduledStart"]> | null): Promise<void> =>
    this.editor.setScheduledStart(id, state)
  setAutoFixCi = (id: TaskId | string, state: Parameters<TaskEditor["setAutoFixCi"]>[1]): Promise<void> =>
    this.editor.setAutoFixCi(id, state)
  setPrompt = (id: TaskId | string, prompt: string): Promise<void> => this.editor.setPrompt(id, prompt)

  async deleteTask(id: TaskId | string, opts?: TaskDeletionOpts): Promise<void> {
    await this.deletions.deleteNow(id, opts)
  }

  async prepareTaskDeletion(
    id: TaskId | string,
    opts?: TaskDeletionOpts,
    tell?: (left: CheckpointsLeft) => void,
    onLost?: TellLost,
  ): Promise<boolean> {
    return this.deletions.prepare(id, opts, tell, onLost)
  }

  async beginTaskDeletion(id: TaskId | string): Promise<boolean> {
    return this.deletions.begin(id)
  }

  async finishTaskDeletion(id: TaskId | string): Promise<void> {
    return this.deletions.finish(id)
  }

  async landPreflight(id: TaskId | string, repo?: string): Promise<LandPreflightResult> {
    const task = this.requireTask(id)
    assertOwnsBranch(task)
    if (task.deletion) throw new TaskDeletingError(String(task.id))
    pickRepos(task, repo)
    const shared = (path: string) => sharesPath(this.store.list(), task, path)
    if (task.extraRepos?.length) return landPreflightAll(task, repo, undefined, shared)
    const probe = await landPreflight(task)
    if (probe.refusal) return probe
    return {
      ...probe,
      ...(await landOutlook({ ...task, repo: gitRepoOf(task) }, probe, shared(task.worktreePath))),
    }
  }

  async landTask(id: TaskId | string, opts?: LandTaskOpts): Promise<LandResult> {
    const task = this.requireTask(id)
    if (task.deletion) throw new TaskDeletingError(String(task.id))
    return landRouted(task, opts ?? {}, {
      list: () => this.store.list(),
      worktrees: this.worktrees,
      tearDownSession: this.tearDownSession,
      clearWorktreePath: (tid) => this.clearWorktreePath(tid),
      clearRepoWorktreePath: (tid, name) => this.clearRepoWorktreePath(tid, name),
    })
  }

  async clearRepoWorktreePath(id: TaskId | string, repoName: string): Promise<void> {
    const task = this.store.get(id)
    if (!task?.extraRepos?.some((x) => x.name === repoName)) return this.clearWorktreePath(id)
    await this.store.update(task.id, {
      extraRepos: task.extraRepos.map((x) => (x.name === repoName ? { ...x, worktreePath: "" } : x)),
    })
  }

  async settleProjectRows(hasTabs: (taskId: string) => boolean): Promise<void> {
    const flagged = this.store.list().filter((task) => task.fromProjectRow)
    if (flagged.length === 0) return
    for (const task of flagged) {
      this.projects.ensureIfEligible(task.repo, "explicit")
      const holds =
        task.archived === true ||
        hasTabs(String(task.id)) ||
        this.store.list().some((t) => t.parentTaskId === task.id || t.sharesWorkspaceOf === task.id)
      if (holds) await this.store.update(task.id, { fromProjectRow: undefined })
      else {
        await this.store.remove(task.id)
        this.worktreeCoordinator.forget(task.id)
      }
    }
    const left = this.store.list()
    const repos = flagged.map((task) => task.repo).filter((repo) => left.some((t) => samePath(t.repo, repo)))
    for (let i = repos.length - 2; i >= 0; i--) {
      await this.editor.moveProject(repos[i] as string, repos[i + 1] as string, "before").catch(() => {})
    }
  }

  async forgetProject(repo: string): Promise<void> {
    this.projects.forget(repo)
  }

  async discoverAdoptableWorktrees(repo: string): Promise<readonly AdoptableWorktree[]> {
    if (!repo) throw new Error("discoverAdoptableWorktrees: repo is required")
    return this.worktreeCoordinator.discoverAdoptable(repo)
  }

  async adoptWorktree(input: {
    readonly repo: string
    readonly worktreePath: string
    readonly branch?: string
    readonly vendor?: VendorId
    readonly title?: string
    readonly ifExists?: "error" | "return"
  }): Promise<Task> {
    if (!input.repo) throw new Error("adoptWorktree: repo is required")
    if (!input.worktreePath) throw new Error("adoptWorktree: worktreePath is required")
    return this.worktreeCoordinator.adopt(input)
  }

  private requireTask(id: TaskId | string): Task {
    return requireTask(this.store, id)
  }
}
