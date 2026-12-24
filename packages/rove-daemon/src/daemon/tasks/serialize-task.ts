import { linkedWorkspace, repoIdOf } from "../../repo-id.ts"
import type { TaskWorkspace, WireWorkspace } from "../../workspace.ts"
import type { DaemonTask } from "../contracts/contracts.ts"
import type { SerializedTask } from "../contracts/protocol.ts"

export function displayTaskTitle(task: Pick<DaemonTask, "title" | "branch" | "worktreePath" | "repo">): string {
  return task.title || task.branch || task.worktreePath || task.repo || "scratch"
}

export function serializeTask(task: DaemonTask): SerializedTask {
  const repoId = repoIdOf(task.repo)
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
    ...(task.workspace ? { workspace: wireWorkspace(task.workspace, task.worktreePath) } : {}),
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

function wireWorkspace(ws: TaskWorkspace, dir: string): WireWorkspace {
  return ws.backend === "remote" ? { ...ws, ...linkedWorkspace(dir) } : ws
}
