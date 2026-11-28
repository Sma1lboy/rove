/**
 * `spawnChildTask`: a new conversation as a child of an existing task, either
 * in the parent's own directory (a shared child) or in a fresh worktree cut
 * from the parent's current branch tip. Takes its collaborators, not the
 * Orchestrator.
 */

import { isAbsolute, relative, resolve, sep } from "node:path"
import { PLACEHOLDER_TASK_TITLE, sanitizeTaskTitle } from "@sma1lboy/rove-core/orchestrator/title.ts"
import { isGitRepo, isRemoteRepoKey, resolveMainRepoRoot } from "@sma1lboy/rove-core/state/repos.ts"
import { isUngrouped } from "@sma1lboy/rove-core/types/task-scratch.ts"
import type { Task, TaskId } from "@sma1lboy/rove-core/types/task.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import type { SpawnChildInput } from "@sma1lboy/rove-daemon/daemon/child-contracts"
import type { TaskDispatcher } from "@sma1lboy/rove-daemon/daemon/contracts"
import { gitRepoOf, lineageRootId, taskCwd } from "@sma1lboy/rove-daemon/task-tree"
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
  /** Materialises a managed task's worktree (a sharer resolves to its owner's). */
  readonly ensureWorktree: (id: TaskId) => Promise<string>
}

/** Fields the caller picks for a child; everything else comes from the parent. */
export interface ChildRowFields {
  /** The tree parent: the spawning task's top-level ancestor ({@link lineageRootId}). */
  readonly parentTaskId: string
  readonly title: string
  readonly vendor: Task["vendor"]
  readonly command?: string
  readonly dispatcher?: TaskDispatcher
  readonly prompt?: string
  readonly modelEffort?: string
  readonly model?: string
  readonly tier?: string
  readonly groupId?: string
}

/** The row of a child that shares `parent`'s directory (`workspace`), owner resolved through the parent's own sharing. */
export function sharedChildRow(parent: Task, workspace: string, fields: ChildRowFields): TaskCreateInput {
  const command = fields.command?.trim()
  return {
    repo: parent.repo,
    branch: parent.kind === "task" ? parent.branch : "",
    worktreePath: workspace,
    status: "backlog",
    kind: parent.kind === "task" ? "task" : "dir",
    // A child lists under its parent, so it sits in the parent's group: Ungrouped too.
    ...(isUngrouped(parent) ? { noProject: true } : {}),
    title: fields.title,
    vendor: fields.vendor,
    ...(command ? { command } : {}),
    ...(fields.modelEffort ? { modelEffort: fields.modelEffort } : {}),
    ...(fields.model ? { model: fields.model } : {}),
    ...(fields.tier ? { tier: fields.tier } : {}),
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

  // A lazy managed parent has no directory until first entered.
  const workspace = found.kind === "task" ? await deps.ensureWorktree(found.id) : found.worktreePath
  const parent = deps.store.get(found.id) ?? found
  const cwd = taskCwd({ worktreePath: workspace, cwdSubpath: parent.cwdSubpath })
  const links = scanLinkedRepos(cwd)

  // A child with neither engine field set runs what its parent runs.
  const inherit = !input.vendor && !input.command
  const common = {
    parentTaskId: lineageRootId(deps.store.list(), parent.id),
    title: sanitizeTaskTitle(input.title ?? PLACEHOLDER_TASK_TITLE) || PLACEHOLDER_TASK_TITLE,
    vendor: input.vendor ?? parent.vendor,
    command: input.command ?? (inherit ? parent.command : undefined),
    dispatcher: input.dispatcher as TaskDispatcher | undefined,
    prompt: input.prompt,
    modelEffort: input.modelEffort,
    model: input.model,
    tier: input.tier,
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
  // Keep a managed parent's own repo key; a dir or linked repo resolves to its primary checkout.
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
    tier: common.tier,
    groupId: common.groupId,
    branch: input.branch,
    worktreeName: input.worktreeName,
  })
  // A moved parent's child is cut from the repo that owns the checkout but shows under the parent's project.
  if (!source && parent.gitRepo) await deps.store.update(child.id, { repo: parent.repo, gitRepo: parent.gitRepo })
  if (input.lazy) {
    if (input.prompt) await deps.store.update(child.id, { prompt: input.prompt })
    return { task: deps.store.get(child.id) ?? child, parentDirty, sharedLinks: source ? [] : links.map((l) => l.name) }
  }
  // Eager, so a refused checkout surfaces here and never leaves a pathless child.
  try {
    await deps.ensureWorktree(child.id)
  } catch (err) {
    // A checkout that got as far as the row is brand new: take it and its fresh branch down too.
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

/** `--isolate-in` names a top-level link: by name, or by a path that resolves to one directly under `cwd`. */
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

/** Unreadable status reads as clean: the flag is advisory, never a reason to refuse a spawn. */
async function isDirty(deps: SpawnChildDeps, dir: string): Promise<boolean> {
  try {
    return (await deps.worktrees.dirtyPaths(dir)).length > 0
  } catch {
    return false
  }
}
