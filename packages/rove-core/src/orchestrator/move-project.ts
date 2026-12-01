import { isHomeDir } from "@sma1lboy/rove-core/state/project-eligibility.ts"
import { isRemoteRepoKey } from "@sma1lboy/rove-core/state/repos.ts"
import { isUngrouped } from "@sma1lboy/rove-core/types/task-scratch.ts"
import type { Task, TaskId } from "@sma1lboy/rove-core/types/task.ts"
import { gitRepoOf, subtreeIds } from "@sma1lboy/rove-daemon/task-tree"
import { normalizeMainRepo, titleFromRepo } from "./core-helpers.ts"
import { MoveRefusedError, TaskDeletingError, TaskNotFoundError } from "./errors.ts"
import type { TaskIndexStore } from "./index/store.ts"

export interface MoveProjectDeps {
  readonly store: TaskIndexStore
  readonly ensureProject: (repo: string) => Promise<string>
}

function refuse(task: Task, targetRepo: string | null, tasks: readonly Task[]): void {
  if (task.routine) {
    throw new MoveRefusedError(
      "TASK_NOT_MOVABLE",
      `${task.id} is a routine session; the sidebar keeps those in the routine fold`,
    )
  }
  if (task.extraRepos?.length) {
    throw new MoveRefusedError(
      "TASK_NOT_MOVABLE",
      `${task.id} spans several repos; it has no single project to move to`,
    )
  }
  if (isRemoteRepoKey(task.repo) || (targetRepo !== null && isRemoteRepoKey(targetRepo))) {
    throw new MoveRefusedError(
      "REMOTE_MOVE_UNSUPPORTED",
      `task ${task.id} or the target lives on a remote project — move it from that machine's rove`,
    )
  }
  if (task.parentTaskId) {
    throw new MoveRefusedError(
      "CHILD_NOT_MOVABLE",
      `${task.id} is a child of ${task.parentTaskId} — move the parent (or \`update --parent none\` first); its children follow it`,
    )
  }
  if (targetRepo !== null && isHomeDir(normalizeMainRepo(targetRepo).repo)) {
    throw new MoveRefusedError("HOME_NOT_A_PROJECT", `${targetRepo} is the home directory, which is never a project`)
  }
  if (targetRepo !== null && task.kind === "dir" && isHomeDir(task.worktreePath)) {
    throw new MoveRefusedError(
      "HOME_NOT_A_PROJECT",
      `${task.id} runs in the home directory; its sessions always stay in Ungrouped`,
    )
  }
  if (targetRepo === null && isUngrouped(task)) {
    throw new MoveRefusedError("SAME_PROJECT", `task ${task.id} is already Ungrouped`)
  }
  if (
    targetRepo !== null &&
    !isUngrouped(task) &&
    normalizeMainRepo(task.repo).key === normalizeMainRepo(targetRepo).key
  ) {
    throw new MoveRefusedError("SAME_PROJECT", `task ${task.id} already belongs to ${task.repo}`)
  }
  if (targetRepo === null && task.kind !== "dir") {
    throw new MoveRefusedError(
      "TASK_NOT_MOVABLE",
      `${task.id} is a worktree session; only directory sessions go to Ungrouped`,
    )
  }
  for (const id of subtreeIds(tasks, String(task.id))) {
    if (tasks.find((t) => String(t.id) === id)?.deletion) throw new TaskDeletingError(id)
  }
}

export type MoveProjectResult = { readonly repo: string | null; readonly moved: readonly string[] }

export async function moveTaskToProjectRow(
  deps: MoveProjectDeps,
  id: TaskId | string,
  repo: string | null,
): Promise<MoveProjectResult> {
  const task = deps.store.get(id)
  if (!task) throw new TaskNotFoundError(String(id))
  const tasks = deps.store.list()
  refuse(task, repo, tasks)

  if (repo === null) {
    const moved = subtreeIds(tasks, String(task.id))
    for (const row of tasks.filter((t) => moved.includes(String(t.id)))) {
      if (row.kind !== "dir") {
        await deps.store.update(row.id, { repo: gitRepoOf(row), gitRepo: undefined })
        continue
      }
      await deps.store.update(row.id, { repo: row.worktreePath, gitRepo: undefined, noProject: true })
    }
    return { repo: null, moved }
  }

  const target = await deps.ensureProject(repo)
  const moved = subtreeIds(tasks, String(task.id))
  for (const rowId of moved) {
    const row = tasks.find((t) => String(t.id) === rowId)
    if (!row) continue
    if (row.kind === "task" && row.worktreePath) {
      const origin = gitRepoOf(row)
      const home = normalizeMainRepo(origin).key === normalizeMainRepo(target).key
      await deps.store.update(row.id, { repo: target, gitRepo: home ? undefined : origin })
      continue
    }
    await deps.store.update(row.id, {
      repo: target,
      ...(row.kind === "task" ? { gitRepo: undefined } : {}),
      ...(row.noProject ? { noProject: undefined, title: row.title || titleFromRepo(target) } : {}),
    })
  }
  return { repo: target, moved }
}
