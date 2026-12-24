import { linkedWorkspace, repoIdOf } from "../../repo-id.ts"
import type { WireWorkspace } from "../../workspace.ts"
import type { DaemonTask } from "../contracts/contracts.ts"
import type { SerializedTask } from "../contracts/protocol.ts"

export function displayTaskTitle(task: Pick<DaemonTask, "title" | "branch" | "worktreePath" | "repo">): string {
  return task.title || task.branch || task.worktreePath || task.repo || "scratch"
}

export function serializeTask(task: DaemonTask): SerializedTask {
  return rowOf(task, repoIdOf(task.repo), wireWorkspaceOf(task))
}

export function rowKeeper(): (tasks: readonly DaemonTask[]) => SerializedTask[] {
  const made = new WeakMap<DaemonTask, { readonly from: string; readonly row: SerializedTask }>()
  return (tasks) => {
    const ids = new Map<string, string | undefined>()
    return tasks.map((task) => {
      if (!ids.has(task.repo)) ids.set(task.repo, repoIdOf(task.repo))
      const repoId = ids.get(task.repo)
      const workspace = wireWorkspaceOf(task)
      const from = workspace?.backend === "remote" ? JSON.stringify([repoId, workspace]) : (repoId ?? "")
      const known = made.get(task)
      if (known?.from === from) return known.row
      const row = rowOf(task, repoId, workspace)
      made.set(task, { from, row })
      return row
    })
  }
}

function rowOf(task: DaemonTask, repoId: string | undefined, workspace: WireWorkspace | undefined): SerializedTask {
  return {
    id: task.id,
    title: displayTaskTitle(task),
    repo: task.repo,
    branch: task.branch,
    worktreePath: task.worktreePath,
    kind: task.kind ?? "task",
    ...(task.noProject ? { noProject: true } : {}),
    ...(task.connector ? { connector: task.connector } : {}),
    ...(task.routine ? { routine: task.routine } : {}),
    status: task.status,
    pinned: task.pinned ?? false,
    ...(task.kept ? { kept: true } : {}),
    ...(task.notes ? { notes: task.notes } : {}),
    ...(task.todos ? { todos: task.todos } : {}),
    ...(task.archived ? { archived: true } : {}),
    vendor: task.vendor,
    command: task.command,
    prStatus: task.prStatus,
    modelEffort: task.modelEffort,
    model: task.model,
    ...(task.profile ? { profile: task.profile } : {}),
    groupId: task.groupId,
    groupTitle: task.groupTitle,
    observedLanguage: task.observedLanguage,
    deletion: task.deletion,
    quotaResume: task.quotaResume,
    scheduledStart: task.scheduledStart,
    ...(task.autoFixCi ? { autoFixCi: task.autoFixCi } : {}),
    linkedWorkItem: task.linkedWorkItem,
    dispatcher: task.dispatcher,
    ...(task.parentTaskId ? { parentTaskId: task.parentTaskId } : {}),
    ...(task.sharesWorkspaceOf ? { sharesWorkspaceOf: task.sharesWorkspaceOf } : {}),
    ...(task.cwdSubpath ? { cwdSubpath: task.cwdSubpath } : {}),
    ...(task.ptyAlias ? { ptyAlias: task.ptyAlias } : {}),
    ...(task.extraRepos?.length ? { extraRepos: task.extraRepos } : {}),
    ...(workspace ? { workspace } : {}),
    ...(task.sessionPrs?.length ? { sessionPrs: task.sessionPrs } : {}),
    requireReport: task.requireReport,
    ...(task.worktreeOnly ? { worktreeOnly: true } : {}),
    ...(task.worktreeRemoved ? { worktreeRemoved: true } : {}),
    prompt: task.prompt,
    baseRef: task.baseRef,
    worktreeName: task.worktreeName,
    ...(task.gitRepo ? { gitRepo: task.gitRepo } : {}),
    report: task.report,
    ...(task.progress ? { progress: task.progress } : {}),
    ...(repoId ? { repoId } : {}),
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  }
}

export function withoutPrompt(row: SerializedTask): SerializedTask {
  if (row.prompt === undefined) return row
  const { prompt: _prompt, ...rest } = row
  return { ...rest, hasPrompt: true }
}

function wireWorkspaceOf({ workspace, worktreePath }: DaemonTask): WireWorkspace | undefined {
  return workspace?.backend === "remote" ? { ...workspace, ...linkedWorkspace(worktreePath) } : workspace
}
