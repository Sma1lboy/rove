import { isAbsolute, relative, resolve, sep } from "node:path"
import { inheritedPins } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { PLACEHOLDER_TASK_TITLE, sanitizeTaskTitle } from "@sma1lboy/rove-core/orchestrator/title.ts"
import { isGitRepo, isRemoteRepoKey, resolveMainRepoRoot } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { isUngrouped } from "@sma1lboy/rove-core/types/task-scratch.ts"
import type { Task, TaskId } from "@sma1lboy/rove-core/types/task.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import type { SpawnChildInput } from "@sma1lboy/rove-daemon/daemon/contracts/child-contracts.ts"
import type { TaskDispatcher } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { gitRepoOf, lineageRootId, taskCwd } from "@sma1lboy/rove-daemon/task-tree.ts"
import { canonPath } from "./core-helpers.ts"
import type { CreateTaskInput } from "./create-task-input.ts"
import {
  NotAGitRepoError,
  NotALinkedRepoError,
  RemoteParentUnsupportedError,
  TaskDeletingError,
  TaskNotFoundError,
} from "./errors.ts"
import type { TaskCreateInput, TaskIndexStore } from "./index/store.ts"
import { type LinkedRepo, scanLinkedRepos } from "./linked-repos.ts"
import { git, headCommit } from "./worktree/git.ts"
import type { GitWorktreeManager } from "./worktree/manager.ts"

export type { SpawnChildInput }

export interface SpawnChildResult {
  readonly task: Task
  readonly parentDirty: boolean
  readonly sharedLinks: string[]
}

export interface SpawnChildDeps {
  readonly store: TaskIndexStore
  readonly worktrees: Pick<GitWorktreeManager, "dirtyPaths" | "remove">
  readonly createTask: (input: CreateTaskInput) => Promise<Task>
  readonly ensureWorktree: (id: TaskId) => Promise<string>
}

export interface ChildRowFields {
  readonly parentTaskId: string
  readonly title: string
  readonly vendor: Task["vendor"]
  readonly command?: string
  readonly dispatcher?: TaskDispatcher
  readonly prompt?: string
  readonly modelEffort?: string
  readonly model?: string
  readonly profile?: string
  readonly groupId?: string
}

export function sharedChildRow(parent: Task, workspace: string, fields: ChildRowFields): TaskCreateInput {
  const command = fields.command?.trim()
  return {
    repo: parent.repo,
    branch: parent.kind === "task" ? parent.branch : "",
    worktreePath: workspace,
    status: "backlog",
    kind: parent.kind === "task" ? "task" : "dir",
    ...(isUngrouped(parent) ? { noProject: true } : {}),
    ...(parent.workspace?.backend === "remote" ? { workspace: parent.workspace } : {}),
    title: fields.title,
    vendor: fields.vendor,
    ...(command ? { command } : {}),
    ...(fields.modelEffort ? { modelEffort: fields.modelEffort } : {}),
    ...(fields.model ? { model: fields.model } : {}),
    ...(fields.profile ? { profile: fields.profile } : {}),
    ...(fields.groupId ? { groupId: fields.groupId } : {}),
    ...(fields.dispatcher ? { dispatcher: fields.dispatcher } : {}),
    ...(parent.kind === "task" && parent.baseRef ? { baseRef: parent.baseRef } : {}),
    ...(parent.cwdSubpath ? { cwdSubpath: parent.cwdSubpath } : {}),
    ...(fields.prompt ? { prompt: fields.prompt } : {}),
    parentTaskId: toTaskId(fields.parentTaskId),
    sharesWorkspaceOf: toTaskId(parent.sharesWorkspaceOf ?? parent.id),
  }
}

export async function spawnChildTaskRow(deps: SpawnChildDeps, input: SpawnChildInput): Promise<SpawnChildResult> {
  const found = deps.store.get(input.parentTaskId)
  if (!found) throw new TaskNotFoundError(input.parentTaskId)
  if (found.deletion) throw new TaskDeletingError(String(found.id))
  if (isRemoteRepoKey(found.repo)) throw new RemoteParentUnsupportedError(String(found.id))
  if (input.isolateIn && !input.worktree) throw new Error("INVALID_SPAWN: isolateIn needs a worktree child")

  const workspace = found.kind === "task" ? await deps.ensureWorktree(found.id) : found.worktreePath
  const parent = deps.store.get(found.id) ?? found
  const cwd = taskCwd({ worktreePath: workspace, cwdSubpath: parent.cwdSubpath })
  const links = scanLinkedRepos(cwd)

  const inherit = !input.vendor && !input.command
  const vendor = input.vendor ?? parent.vendor
  const pins = input.worktree ? {} : inheritedPins(parent, input)
  const common = {
    parentTaskId: lineageRootId(deps.store.list(), parent.id),
    title: sanitizeTaskTitle(input.title ?? PLACEHOLDER_TASK_TITLE) || PLACEHOLDER_TASK_TITLE,
    vendor,
    command: input.command ?? (inherit ? parent.command : undefined),
    dispatcher: input.dispatcher as TaskDispatcher | undefined,
    prompt: input.prompt,
    modelEffort: (input.modelEffort ?? pins.modelEffort) || undefined,
    model: (input.model ?? pins.model) || undefined,
    profile: input.profile ?? (inherit ? parent.profile : undefined),
    groupId: input.groupId,
  }

  if (!input.worktree) {
    const task = await deps.store.create(sharedChildRow(parent, workspace, common))
    return { task, parentDirty: await isDirty(deps, cwd), sharedLinks: links.map((l) => l.name) }
  }

  const source = input.isolateIn ? requireLink(links, input.isolateIn, cwd) : undefined
  const sourceDir = source?.path ?? cwd
  if (!source && !isGitRepo(sourceDir)) throw new NotAGitRepoError(sourceDir)

  const top = source ? sourceDir : gitOut(sourceDir, ["rev-parse", "--show-toplevel"])
  const sub = relative(canonPath(top), canonPath(sourceDir))
  const cwdSubpath = sub && !sub.split(sep).includes("..") && !isAbsolute(sub) ? sub : undefined
  const baseRef = input.baseRef?.trim() || headCommit(sourceDir)
  const repo = source || parent.kind === "dir" ? resolveMainRepoRoot(sourceDir) : gitRepoOf(parent)
  const parentDirty = await isDirty(deps, sourceDir)

  const child = await deps.createTask({
    repo,
    title: common.title,
    baseRef,
    vendor: common.vendor,
    command: common.command,
    dispatcher: common.dispatcher,
    parentTaskId: toTaskId(common.parentTaskId),
    ...(input.worktreeOnly ? { worktreeOnly: true } : {}),
    cwdSubpath,
    projectIntent: "derived",
    modelEffort: common.modelEffort,
    model: common.model,
    profile: common.profile,
    groupId: common.groupId,
    branch: input.branch,
    worktreeName: input.worktreeName,
  })
  if (!source && parent.gitRepo) await deps.store.update(child.id, { repo: parent.repo, gitRepo: parent.gitRepo })
  if (input.lazy) {
    if (input.prompt) await deps.store.update(child.id, { prompt: input.prompt })
    return { task: deps.store.get(child.id) ?? child, parentDirty, sharedLinks: source ? [] : links.map((l) => l.name) }
  }
  try {
    await deps.ensureWorktree(child.id)
  } catch (err) {
    const partial = deps.store.get(child.id)
    if (partial?.worktreePath) {
      await deps.worktrees
        .remove(partial.worktreePath, {
          force: true,
          deleteBranch: true,
          repo: gitRepoOf(partial),
          branch: partial.branch,
        })
        .catch((cleanup) => console.error(`[rove] spawn rollback failed for ${partial.worktreePath}:`, cleanup))
    }
    await deps.store.remove(child.id)
    throw err
  }
  if (input.prompt) await deps.store.update(child.id, { prompt: input.prompt })
  const task = deps.store.get(child.id) ?? child
  return { task, parentDirty, sharedLinks: source ? [] : links.map((l) => l.name) }
}

function requireLink(links: readonly LinkedRepo[], isolateIn: string, cwd: string): LinkedRepo {
  const name = isAbsolute(isolateIn) || isolateIn.includes("/") ? relative(cwd, resolve(cwd, isolateIn)) : isolateIn
  const link = links.find((l) => l.name === name)
  if (!link)
    throw new NotALinkedRepoError(
      isolateIn,
      links.map((l) => l.name),
    )
  return link
}

function gitOut(cwd: string, args: readonly string[]): string {
  return git(args, { cwd, readOnly: true }).stdout.trim()
}

async function isDirty(deps: SpawnChildDeps, dir: string): Promise<boolean> {
  try {
    return (await deps.worktrees.dirtyPaths(dir)).length > 0
  } catch {
    return false
  }
}
