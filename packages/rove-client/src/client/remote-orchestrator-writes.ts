import { botSessionArchived, botSessionRenamed } from "@sma1lboy/rove-core/bots/session.ts"
import type { CIFailingCheck, CIFailingChecksRead } from "@sma1lboy/rove-core/github/ci-prompt.ts"
import type { LandResult } from "@sma1lboy/rove-core/orchestrator/land.ts"
import type { SpawnChildInput, SpawnChildResult } from "@sma1lboy/rove-core/orchestrator/spawn-child.ts"
import type { WorktreeResidue } from "@sma1lboy/rove-core/orchestrator/worktree/manager-remove.ts"
import type { StoredFieldNote } from "@sma1lboy/rove-core/state/issues/field-notes.ts"
import type { Task, TaskId, TaskStatus, VendorId } from "@sma1lboy/rove-core/types/task.ts"
import type { AdoptableWorktree, WorktreeProject } from "@sma1lboy/rove-core/types/worktree.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type { ArchivePreflightRow } from "@sma1lboy/rove-daemon/daemon/contracts/archive-contracts.ts"
import type { CheckpointsLeft, TaskDeleteOptions } from "@sma1lboy/rove-daemon/daemon/contracts/child-contracts.ts"
import type {
  Automation,
  AutomationRun,
  AutomationRunStatus,
} from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import type { SyncRepoResult } from "@sma1lboy/rove-daemon/daemon/contracts/land-contracts.ts"
import type { LandPreflightResult } from "@sma1lboy/rove-daemon/daemon/contracts/land-contracts.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { TeardownScope } from "@sma1lboy/rove-daemon/daemon/pty/pty-alias.ts"
import type { RepoIssues } from "@sma1lboy/rove-daemon/daemon/stores/issues-store.ts"
import type { WorkItem } from "@sma1lboy/rove-daemon/daemon/stores/work-items.ts"
import { syncFailure } from "@sma1lboy/rove-daemon/daemon/worktree/sync-failure.ts"
import { type RecentTaskEvent, deserializeTask } from "./remote-orchestrator-payloads.ts"

type ReqName = Parameters<RoveDaemonClient["request"]>[0]

const fire = (client: RoveDaemonClient, method: ReqName, payload: Record<string, unknown>): void => {
  void client.request(method, payload).catch(() => {})
}

const taskReq = (client: RoveDaemonClient, method: ReqName, id: TaskId | string, extra?: Record<string, unknown>) =>
  client.request(method, { taskId: String(id), ...extra }).then(() => undefined)

export async function createTaskOp(
  client: RoveDaemonClient,
  input: {
    repo: string
    title?: string
    branch?: string
    baseRef?: string
    worktreeName?: string
    extraRepos?: readonly { repo: string; baseRef?: string }[]
    vendor?: VendorId
    modelEffort?: string
    model?: string
    profile?: string
    groupId?: string
    forkFrom?: string
  },
): Promise<Task> {
  const { modelEffort, ...rest } = input
  const res = await client.request<{ task: SerializedTask }>("task.create", { ...rest, effort: modelEffort })
  return deserializeTask(res.task)
}

export const ensureProjectOp = async (client: RoveDaemonClient, repo: string): Promise<string> =>
  (await client.request<{ repo: string }>("project.ensure", { repo })).repo

export async function openDirectoryTaskOp(
  client: RoveDaemonClient,
  {
    modelEffort,
    ...wire
  }: {
    dir: string
    noProject?: boolean
    shell?: boolean
    vendor?: VendorId
    model?: string
    modelEffort?: string
    profile?: string
    title?: string
  },
): Promise<Task> {
  const res = await client.request<{ task: SerializedTask }>("task.openDir", { ...wire, effort: modelEffort })
  return deserializeTask(res.task)
}

export async function moveTaskToProjectOp(
  client: RoveDaemonClient,
  id: TaskId | string,
  repo: string | null,
): Promise<{ repo: string | null; moved: readonly string[] }> {
  const res = await client.request<{ repo: string | null; moved: readonly string[] }>("task.moveToProject", {
    taskId: String(id),
    repo,
  })
  return { repo: res.repo, moved: res.moved }
}

export const setParentOp = (client: RoveDaemonClient, id: TaskId | string, parentId: string | null): Promise<void> =>
  taskReq(client, "task.setParent", id, { parentTaskId: parentId })

export const ensureWorktreeOp = async (client: RoveDaemonClient, id: TaskId | string): Promise<string> =>
  (await client.request<{ worktreePath: string }>("task.ensureWorktree", { taskId: String(id) })).worktreePath

export const forgetProjectOp = async (client: RoveDaemonClient, repo: string): Promise<void> => {
  await client.request("project.forget", { repo })
}

export const reportEngineInterruptOp = (client: RoveDaemonClient, taskId: TaskId | string, tabId: string): void =>
  fire(client, "engine.reportEvent", { kind: "turn-interrupted", taskId: String(taskId), tabId })

export const setTitleOp = (client: RoveDaemonClient, id: TaskId | string, title: string): Promise<void> =>
  taskReq(client, "task.rename", id, { title }).then(() => botSessionRenamed(client, String(id), title))

export const setBranchOp = (client: RoveDaemonClient, id: TaskId | string, branch: string): Promise<void> =>
  taskReq(client, "task.setBranch", id, { branch })

export const setVendorOp = (
  client: RoveDaemonClient,
  id: TaskId | string,
  vendor: VendorId,
  effort?: string,
  model?: string,
): Promise<void> =>
  taskReq(client, "task.setVendor", id, {
    vendor,
    ...(effort !== undefined ? { effort } : {}),
    ...(model !== undefined ? { model } : {}),
  })

export const setCommandOp = (
  client: RoveDaemonClient,
  id: TaskId | string,
  command: string,
  vendor?: VendorId,
): Promise<void> => taskReq(client, "task.setCommand", id, { command, ...(vendor ? { vendor } : {}) })

export const setPinnedOp = (client: RoveDaemonClient, id: TaskId | string, pinned?: boolean): Promise<void> =>
  taskReq(client, "task.pin", id, { pinned })

export interface ArchiveResult {
  readonly changed?: readonly string[]
  readonly promoted?: readonly string[]
}

export const archivePreflightOp = async (
  client: RoveDaemonClient,
  id: TaskId | string,
): Promise<readonly ArchivePreflightRow[]> =>
  (await client.request<{ tasks: ArchivePreflightRow[] }>("task.archivePreflight", { taskIds: [String(id)] })).tasks

export const archiveTaskOp = async (
  client: RoveDaemonClient,
  id: TaskId | string,
  archived: boolean,
  force?: boolean,
  promote?: boolean,
  back?: ArchiveResult,
): Promise<ArchiveResult> => {
  const res = await client.request<ArchiveResult>("task.archive", {
    taskId: String(id),
    archived,
    force,
    promote,
    ...(back?.changed ? { only: back.changed } : {}),
    ...(back?.promoted ? { adopt: back.promoted } : {}),
  })
  await botSessionArchived(client, String(id), archived)
  return res ?? {}
}

export const moveTaskOp = (client: RoveDaemonClient, id: TaskId | string, delta: -1 | 1): Promise<void> =>
  taskReq(client, "task.move", id, { direction: delta < 0 ? "up" : "down" })

export const moveProjectOp = async (c: RoveDaemonClient, repo: string, target: string, side: "before" | "after") => {
  await c.request("project.move", { repo, target, side })
}

export const setPromptOp = (client: RoveDaemonClient, id: TaskId | string, prompt: string): Promise<void> =>
  taskReq(client, "task.setPrompt", id, { prompt })

export const setStatusOp = (client: RoveDaemonClient, id: TaskId | string, status: TaskStatus): Promise<void> =>
  taskReq(client, "task.status", id, { status })

export interface TaskDeleteReply {
  readonly deleted?: readonly string[]
  readonly teardown?: Readonly<Record<string, TeardownScope>>
  readonly checkpointsLeft?: readonly CheckpointsLeft[]
}

export const deleteTaskOp = (
  client: RoveDaemonClient,
  id: TaskId | string,
  opts?: TaskDeleteOptions,
): Promise<TaskDeleteReply> =>
  client.request<TaskDeleteReply>("task.delete", {
    taskId: String(id),
    force: opts?.force,
    deleteBranch: opts?.deleteBranch,
    cascade: opts?.cascade,
  })

export async function spawnChildTaskOp(client: RoveDaemonClient, input: SpawnChildInput): Promise<SpawnChildResult> {
  const { dispatcher, ...rest } = input
  const res = await client.request<{ task: SerializedTask; parentDirty: boolean; sharedLinks: string[] }>(
    "task.spawn",
    {
      ...rest,
      ...(dispatcher ? { dispatcherTaskId: dispatcher.taskId, dispatcherTabId: dispatcher.tabId } : {}),
    },
  )
  return { task: deserializeTask(res.task), parentDirty: res.parentDirty, sharedLinks: res.sharedLinks }
}

export const dismissAttentionOp = async (
  client: RoveDaemonClient,
  taskId: TaskId | string,
  tabId: string | null,
  at: number,
  deliveryId?: string,
): Promise<boolean> =>
  (
    await client.request<{ deleted: boolean }>("attention.dismiss", {
      taskId: String(taskId),
      ...(tabId !== null ? { tabId } : {}),
      at,
      ...(deliveryId !== undefined ? { deliveryId } : {}),
    })
  ).deleted

export const dismissRoutineAttentionOp = async (client: RoveDaemonClient, automationId: string): Promise<boolean> =>
  (await client.request<{ deleted: boolean }>("attention.dismissRoutine", { automationId })).deleted

export type GateAnswer = { option?: string; text?: string }

export const answerGateOp = async (
  client: RoveDaemonClient,
  gateId: string,
  answer: GateAnswer,
): Promise<{ delivered: boolean }> => ({
  delivered: (
    await client.request<{ delivered: boolean }>("gate.answer", { gateId, ...answer, by: "tui", background: true })
  ).delivered,
})

export const resendGateOp = async (client: RoveDaemonClient, gateId: string): Promise<void> => {
  await client.request("gate.resend", { gateId })
}

export const skipGateOp = async (client: RoveDaemonClient, gateId: string): Promise<void> => {
  await client.request("gate.skip", { gateIds: [gateId] })
}

export const updateAttentionOp = async (
  client: RoveDaemonClient,
  target: { key: string; at: number; gateId?: string },
  action: "read" | "later" | "restore" | "handle",
): Promise<boolean> => (await client.request<{ updated: boolean }>("attention.update", { ...target, action })).updated

export const markAttentionReadOp = async (
  client: RoveDaemonClient,
  taskId: TaskId | string,
  tabId: string | null,
  at: number,
): Promise<boolean> =>
  (
    await client.request<{ updated: boolean }>("attention.read", {
      taskId: String(taskId),
      ...(tabId !== null ? { tabId } : {}),
      at,
    })
  ).updated

export const landPreflightOp = async (client: RoveDaemonClient, id: TaskId | string): Promise<LandPreflightResult> =>
  (await client.request<{ result: LandPreflightResult }>("task.landPreflight", { taskId: String(id), prs: true }))
    .result

export const landTaskOp = async (
  client: RoveDaemonClient,
  id: TaskId | string,
  opts?: { strategy?: "merge" | "squash"; deleteBranch?: boolean; removeWorktree?: boolean; callerCwd?: string },
): Promise<LandResult> =>
  (
    await client.request<{ result: LandResult }>("task.land", {
      taskId: String(id),
      strategy: opts?.strategy,
      deleteBranch: opts?.deleteBranch,
      removeWorktree: opts?.removeWorktree,
      callerCwd: opts?.callerCwd,
    })
  ).result

export const discoverAdoptableWorktreesOp = async (
  client: RoveDaemonClient,
  repo: string,
): Promise<readonly AdoptableWorktree[]> =>
  (await client.request<{ worktrees: AdoptableWorktree[] }>("worktree.discoverAdoptable", { repo })).worktrees

export const adoptWorktreeOp = async (
  client: RoveDaemonClient,
  input: { repo: string; worktreePath: string; branch?: string; vendor?: VendorId; title?: string },
): Promise<Task> => deserializeTask((await client.request<{ task: SerializedTask }>("worktree.adopt", input)).task)

export const listWorktreesOp = async (
  client: RoveDaemonClient,
  opts?: { network?: boolean },
): Promise<readonly WorktreeProject[]> =>
  (await client.request<{ projects: WorktreeProject[] }>("worktree.list", { network: opts?.network !== false }))
    .projects

export const removeWorktreeOp = async (
  client: RoveDaemonClient,
  path: string,
  force?: boolean,
): Promise<WorktreeResidue | null> =>
  (await client.request<{ residue?: WorktreeResidue }>("worktree.remove", { path, force })).residue ?? null

export async function syncBaseOp(
  client: RoveDaemonClient,
  taskId: string,
): Promise<{ baseRef: string; alreadyCurrent: boolean }> {
  const res = await client.request<{
    result: { baseRef: string; alreadyCurrent: boolean; repos?: readonly SyncRepoResult[] }
  }>("task.syncBase", { taskId })
  const failed = syncFailure(res.result.repos)
  if (failed) throw new Error(failed.message)
  return res.result
}

export async function failingChecksOp(client: RoveDaemonClient, taskId: string): Promise<CIFailingChecksRead> {
  const res = await client.request<{
    checks?: readonly CIFailingCheck[]
    totalFailing?: number
    unavailable?: { reason: string; detail: string }
  }>("pr.failingChecks", { taskId })
  return {
    checks: res.checks ?? [],
    totalFailing: res.totalFailing ?? 0,
    ...(res.unavailable ? { unavailable: res.unavailable } : {}),
  }
}

export interface RerunFailedChecksResult {
  readonly rerunRuns: number
  readonly external: number
  readonly refused?: string
  readonly unavailable?: { readonly reason: string; readonly detail: string }
}

export async function rerunFailedChecksOp(client: RoveDaemonClient, taskId: string): Promise<RerunFailedChecksResult> {
  const res = await client.request<Partial<RerunFailedChecksResult>>("pr.rerunFailedChecks", { taskId })
  return {
    rerunRuns: res.rerunRuns ?? 0,
    external: res.external ?? 0,
    ...(res.refused ? { refused: res.refused } : {}),
    ...(res.unavailable ? { unavailable: res.unavailable } : {}),
  }
}

export const listIssuesOp = (client: RoveDaemonClient, repoRoot: string): Promise<RepoIssues> =>
  client.request<RepoIssues>("issue.list", { repoRoot })

export const listIssueReposOp = async (client: RoveDaemonClient): Promise<readonly string[]> =>
  (await client.request<{ repos?: readonly string[] }>("issue.repos", {})).repos ?? []

export const listFieldNotesOp = async (client: RoveDaemonClient, repo: string): Promise<readonly StoredFieldNote[]> =>
  (await client.request<{ notes?: readonly StoredFieldNote[] }>("note.list", { repo })).notes ?? []

export const deleteFieldNoteOp = async (client: RoveDaemonClient, repo: string, id: number): Promise<boolean> =>
  (await client.request<{ deleted?: boolean }>("note.delete", { repo, id })).deleted === true

export const mutateIssueOp = (client: RoveDaemonClient, repoRoot: string, op: unknown): Promise<RepoIssues> =>
  client.request<RepoIssues>("issue.mutate", { repoRoot, op })

export const listAutomationsOp = (
  client: RoveDaemonClient,
): Promise<{
  automations: Automation[]
  keepsDaemonAlive: boolean
  lastRunStatus?: Record<string, AutomationRunStatus>
  lastFailure?: Record<string, { readonly at: string; readonly reason: string }>
}> => client.request("automation.list", {})

export const createAutomationOp = (
  client: RoveDaemonClient,
  input: {
    repo?: string
    name: string
    prompt: string
    schedule?: string
    eventTriggers?: Automation["eventTriggers"]
    webhook?: boolean
    scrubEnv?: boolean
    envAllow?: readonly string[]
    target?: Automation["target"]
  },
): Promise<{ automation: Automation }> => client.request("automation.create", input)

export const automationRunsOp = (client: RoveDaemonClient, id: string): Promise<{ runs: AutomationRun[] }> =>
  client.request("automation.runs", { id })

export const setAutomationEnabledOp = (
  client: RoveDaemonClient,
  id: string,
  enabled: boolean,
): Promise<{ automation: Automation }> => client.request("automation.update", { id, enabled })

export const runAutomationNowOp = (client: RoveDaemonClient, id: string): Promise<{ status: string }> =>
  client.request("automation.runNow", { id })

export const deleteAutomationOp = (client: RoveDaemonClient, id: string): Promise<{ deleted: boolean }> =>
  client.request("automation.delete", { id })

export const listWorkItemsOp = (
  client: RoveDaemonClient,
  args: { repo: string; state?: string; limit?: number; search?: string; assignee?: string; refresh?: boolean },
): Promise<{ items: WorkItem[] }> => client.request<{ items: WorkItem[] }>("workitem.list", args)

export const startWorkItemOp = (
  client: RoveDaemonClient,
  args: { repo: string; number: number; vendor?: string; baseRef?: string },
): Promise<{ taskId: string; title: string; started: boolean }> => client.request("workitem.start", args)

export const setActiveTaskOp = async (client: RoveDaemonClient, id: TaskId | string | null): Promise<void> => {
  await client.request("task.setActive", { taskId: id === null ? null : String(id) })
}

export const replyTabCloseOp = (client: RoveDaemonClient, requestId: string, closed: boolean): void =>
  fire(client, "terminalTab.closeReply", { requestId, closed })

export const replyPromptOp = (client: RoveDaemonClient, promptId: string, value?: string): void =>
  fire(client, "ui.promptReply", { promptId, ...(value !== undefined ? { value } : {}) })

export const reportUiEventOp = (
  client: RoveDaemonClient,
  kind: string,
  taskId?: string,
  detail?: Record<string, unknown>,
): void => fire(client, "ui.reportEvent", { kind, ...(taskId ? { taskId } : {}), ...(detail ? { detail } : {}) })

export const recentTaskEventsOp = (
  client: RoveDaemonClient,
  id: TaskId | string,
): Promise<{ events: readonly RecentTaskEvent[] }> => client.request("task.recentEvents", { taskId: String(id) })
