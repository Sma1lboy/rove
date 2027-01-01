import { BOT_CONNECTOR } from "@sma1lboy/rove-core/bots/store.ts"
import { PLACEHOLDER_TASK_TITLE, sanitizeTaskTitle } from "@sma1lboy/rove-core/orchestrator/title.ts"
import { resolvePreferredVendor } from "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
import { isHomeDir } from "@sma1lboy/rove-core/state/repos/project-eligibility.ts"
import { isRemoteRepoKey } from "@sma1lboy/rove-core/state/repos/repos.ts"
import type { Task, TaskDispatcher, TaskId, TaskRoutineLink, VendorId } from "@sma1lboy/rove-core/types/task.ts"
import { DEFAULT_TASK_VENDOR, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { makeSessionFolder } from "@sma1lboy/rove-daemon/daemon/worktree/session-folder.ts"
import { lineageRootId } from "@sma1lboy/rove-daemon/task-tree.ts"
import type { TaskWorkspace } from "@sma1lboy/rove-daemon/workspace.ts"
import { canonPath, normalizeMainRepo, randomDirTaskSuffix, repoWorkingDir, titleFromRepo } from "./core-helpers.ts"
import type { CreateTaskInput } from "./create-task-input.ts"
import { RemoteParentUnsupportedError, TaskDeletingError, TaskNotFoundError } from "./errors.ts"
import type { TaskIndexStore } from "./index/store.ts"
import { planExtraRepos } from "./multi-repo.ts"
import type { ProjectCoordinator } from "./projects.ts"

export interface StoreDeps {
  readonly store: TaskIndexStore
}

export interface CreateDeps extends StoreDeps {
  readonly projects: ProjectCoordinator
  readonly claimWorktreeName: (repo: string, name: string) => Promise<string>
}

export interface OpenDirectoryTaskInput {
  readonly id?: string
  readonly dir: string
  readonly vendor?: VendorId
  readonly noProject?: boolean
  readonly ownFolder?: boolean
  readonly title?: string
  readonly model?: string
  readonly modelEffort?: string
  readonly profile?: string
  readonly routine?: TaskRoutineLink
  readonly workspace?: TaskWorkspace
  readonly parentTaskId?: string
  readonly dispatcher?: TaskDispatcher
}

function nestingParent(store: TaskIndexStore, id: string): TaskId {
  const parent = store.get(id)
  if (!parent) throw new TaskNotFoundError(id)
  if (parent.deletion) throw new TaskDeletingError(String(parent.id))
  if (isRemoteRepoKey(parent.repo)) throw new RemoteParentUnsupportedError(String(parent.id))
  return toTaskId(lineageRootId(store.list(), parent.id))
}

export async function createTaskRow(deps: CreateDeps, input: CreateTaskInput): Promise<Task> {
  if (!input.repo) throw new Error("createTask: repo is required")
  const extraRepos = planExtraRepos(normalizeMainRepo(input.repo).repo, input.extraRepos ?? [])
  if (isHomeDir(normalizeMainRepo(input.repo).repo)) {
    throw new Error(
      `HOME_NOT_A_PROJECT: ${input.repo} is the home directory, which is never a project — open a directory session there instead (it lists in Ungrouped)`,
    )
  }
  const parentTaskId = input.parentTaskId ? nestingParent(deps.store, input.parentTaskId) : undefined
  const underBot = parentTaskId !== undefined && deps.store.get(parentTaskId)?.connector === BOT_CONNECTOR
  const project = underBot ? null : deps.projects.ensureIfEligible(input.repo, input.projectIntent ?? "explicit")
  const repo = project ?? normalizeMainRepo(input.repo).repo
  const title = sanitizeTaskTitle(input.title ?? PLACEHOLDER_TASK_TITLE) || PLACEHOLDER_TASK_TITLE
  const worktreeName = input.worktreeName?.trim()
  if (worktreeName) await deps.claimWorktreeName(repo, worktreeName)
  const task = await deps.store.create({
    ...(input.id ? { id: input.id } : {}),
    repo,
    title,
    branch: input.branch ?? "",
    worktreePath: "",
    status: "backlog",
    kind: "task",
    vendor: input.vendor ?? DEFAULT_TASK_VENDOR,
    ...(input.command?.trim() ? { command: input.command.trim() } : {}),
    ...(input.modelEffort ? { modelEffort: input.modelEffort } : {}),
    ...(input.model?.trim() ? { model: input.model.trim() } : {}),
    ...(input.profile?.trim() ? { profile: input.profile.trim() } : {}),
    ...(input.groupId ? { groupId: input.groupId } : {}),
    ...(input.dispatcher ? { dispatcher: input.dispatcher } : {}),
    ...(parentTaskId ? { parentTaskId } : {}),
    ...(input.worktreeOnly ? { worktreeOnly: true } : {}),
    ...(input.cwdSubpath ? { cwdSubpath: input.cwdSubpath } : {}),
    ...(input.routine ? { routine: input.routine } : {}),
    ...(input.baseRef?.trim() ? { baseRef: input.baseRef.trim() } : {}),
    ...(extraRepos.length > 0 ? { extraRepos } : {}),
    ...(input.workspace ? { workspace: input.workspace } : {}),
    ...(worktreeName ? { worktreeName } : {}),
    ...(input.worktreeRoot ? { worktreeRoot: input.worktreeRoot } : {}),
  })
  return task
}

export async function openDirectoryTaskRow(deps: StoreDeps, input: OpenDirectoryTaskInput): Promise<Task> {
  if (!input.dir) throw new Error("openDirectoryTask: dir is required")
  const remote = isRemoteRepoKey(input.dir)
  const dir = remote ? input.dir : canonPath(input.dir)
  const explicitTitle = input.title ? sanitizeTaskTitle(input.title) : ""
  const parentTaskId = input.parentTaskId ? nestingParent(deps.store, input.parentTaskId) : undefined
  const untitled = input.ownFolder ? PLACEHOLDER_TASK_TITLE : ""
  const title = explicitTitle || (input.noProject ? untitled : `${titleFromRepo(dir)}-${randomDirTaskSuffix()}`)
  return deps.store.create({
    ...(input.id ? { id: input.id } : {}),
    repo: dir,
    title,
    branch: "",
    worktreePath: input.ownFolder ? canonPath(await makeSessionFolder()) : remote ? repoWorkingDir(dir) : dir,
    status: "backlog",
    kind: "dir",
    ...(input.noProject ? { noProject: true } : {}),
    ...(parentTaskId ? { parentTaskId } : {}),
    ...(input.dispatcher ? { dispatcher: input.dispatcher } : {}),
    ...(input.routine ? { routine: input.routine } : {}),
    ...(input.workspace ? { workspace: input.workspace } : {}),
    ...(input.modelEffort ? { modelEffort: input.modelEffort } : {}),
    ...(input.model?.trim() ? { model: input.model.trim() } : {}),
    ...(input.profile?.trim() ? { profile: input.profile.trim() } : {}),
    vendor: input.vendor ?? resolvePreferredVendor(),
  })
}
