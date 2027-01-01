import { type ActivityEntry, buildContext } from "@sma1lboy/rove-api/cli/api/tabs/context-view.ts"
import {
  type RowTokenMap,
  type WorktreeChangesMap,
  liveRowTokens,
} from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { farPathKey } from "@sma1lboy/rove-client/machines/hub.ts"
import { prChip } from "@sma1lboy/rove-client/sidebar/row-chips.ts"
import { BOT_CONNECTOR } from "@sma1lboy/rove-core/bots/store.ts"
import { MAGPIE_ENGINE } from "@sma1lboy/rove-core/engine/core/magpie.ts"
import { engineEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { HEADLESS_SUBCOMMAND } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { parseEngineCommand } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import {
  type AttentionInboxItem,
  type TaskPRStatus,
  attentionInboxItemKey,
} from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { type TaskStatus, tabStatus, taskStatus } from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"
import { rollupPr } from "@sma1lboy/rove-daemon/task-tree.ts"
import { workspaceCapabilities } from "@sma1lboy/rove-daemon/workspace.ts"
import type { EngineRow } from "../rove-ops.ts"
import type {
  AttentionRow,
  MachineTag,
  PrChipKind,
  RowChanges,
  RowTokenChip,
  TaskRow,
  TaskRowPr,
} from "../transport/protocol.ts"
import { cachedListBots } from "./bot-cache.ts"

export type EngineIdentityRow = Pick<EngineRow, "id" | "name" | "command" | "protocol" | "builtin">

export function engineFor(
  task: SerializedTask,
  engines: readonly EngineIdentityRow[],
  live?: string,
): TaskRow["engine"] {
  const command = task.command?.trim()
  if (live === MAGPIE_ENGINE || (command && headlessEngineOf(command) === MAGPIE_ENGINE))
    return { id: MAGPIE_ENGINE, name: engineEntry(MAGPIE_ENGINE).displayName, protocol: "claude" }
  const preset =
    (command ? engines.find((e) => e.id === command || e.command === command) : undefined) ??
    engines.find((e) => e.builtin && e.protocol === task.vendor) ??
    engines.find((e) => e.id === task.vendor)
  if (live && live !== (preset?.protocol ?? task.vendor)) {
    const running = engines.find((e) => e.id === live)
    return running ? { id: running.id, name: running.name, protocol: running.protocol } : { id: null, name: live }
  }
  if (preset) return { id: preset.id, name: preset.name, protocol: preset.protocol }
  return task.vendor ? { id: null, name: task.vendor } : null
}

function headlessEngineOf(command: string): string | undefined {
  const words = parseEngineCommand(command)
  const at = words.indexOf(HEADLESS_SUBCOMMAND)
  return at >= 0 ? words[at + 1] : undefined
}

function liveEngine(tabs: TaskStatus["tabs"] | undefined): string | undefined {
  return tabs?.["tab-1"]?.engine ?? Object.values(tabs ?? {}).find((tab) => tab.engine)?.engine
}

export interface RowExtras {
  readonly changes: WorktreeChangesMap | null
  readonly tokens: RowTokenMap
  readonly labels?: ReadonlyMap<string, string>
}

function rowChanges(map: WorktreeChangesMap | null, task: SerializedTask): RowChanges | undefined {
  const machine = task.origin?.machineId
  const key = machine && machine !== "local" ? farPathKey(machine, task.worktreePath) : task.worktreePath
  if (!map?.has(key)) return undefined
  const c = map.get(key)
  if (c === "no-repo") return { unreadable: true, noRepo: true }
  if (!c) return { unreadable: true }
  return {
    added: c.added,
    deleted: c.deleted,
    ...(c.ahead !== undefined ? { ahead: c.ahead } : {}),
    ...(c.behind !== undefined ? { behind: c.behind } : {}),
    ...(c.head ? { head: c.head } : {}),
  }
}

function rowTokenChips(map: RowTokenMap | undefined, taskId: string, now: number): RowTokenChip[] {
  return liveRowTokens(map, taskId, now).map((t) => ({
    text: t.text,
    ...(t.tone ? { tone: t.tone } : {}),
    source: t.source,
    expiresAt: t.expiresAt,
  }))
}

function prChipKind(task: SerializedTask): PrChipKind | null {
  const chip = prChip(task as unknown as Parameters<typeof prChip>[0])
  return chip?.kind ?? null
}

function rowPr(pr: TaskPRStatus): TaskRowPr {
  return {
    ...(pr.number !== undefined ? { number: pr.number } : {}),
    ...(pr.url ? { url: pr.url } : {}),
    ...(pr.title ? { title: pr.title } : {}),
    ...(pr.additions !== undefined ? { additions: pr.additions } : {}),
    ...(pr.deletions !== undefined ? { deletions: pr.deletions } : {}),
    lifecycle: pr.lifecycle,
    checkState: pr.checkState,
    ...(pr.reviewDecision ? { reviewDecision: pr.reviewDecision } : {}),
    ...(pr.mergeable ? { mergeable: pr.mergeable } : {}),
    ...(pr.mergeState ? { mergeState: pr.mergeState } : {}),
    ...(pr.baseRef ? { baseRef: pr.baseRef } : {}),
    ...(pr.headSha ? { headSha: pr.headSha } : {}),
  }
}

function sessionPrRows(task: SerializedTask): TaskRowPr[] {
  return (task.sessionPrs ?? []).map((entry) => {
    if (entry.status) return rowPr({ ...entry.status, url: entry.status.url ?? entry.url })
    const number = Number(entry.url.match(/\/pull\/(\d+)$/)?.[1])
    return {
      ...(Number.isInteger(number) ? { number } : {}),
      url: entry.url,
      lifecycle: "unknown",
      checkState: "unknown",
    }
  })
}

export function attentionRows(items: readonly AttentionInboxItem[], tasks: readonly SerializedTask[]): AttentionRow[] {
  const byId = new Map(tasks.map((t) => [t.id, t]))
  return items.map((i) => {
    const resumeAt = i.state === "rate_limited" && i.taskId ? byId.get(i.taskId)?.quotaResume?.resumeAt : undefined
    const label = i.detail?.routine?.name
    const deliveryId = i.state === "report_missing" ? i.detail?.delivery?.id : undefined
    const gateId = i.state === "decision_needed" ? i.detail?.gate?.id : undefined
    const automationId = i.detail?.routine?.automationId
    return {
      taskId: i.taskId,
      tabId: i.tabId,
      state: i.state,
      episodeKey: attentionInboxItemKey(i),
      ...(i.detail?.pane ? { pane: i.detail.pane } : {}),
      ...(i.later ? { later: true } : {}),
      unread: i.unread,
      at: i.at,
      ...(resumeAt ? { resumeAt } : {}),
      ...(label ? { label } : {}),
      ...(deliveryId ? { deliveryId } : {}),
      ...(gateId ? { gateId } : {}),
      ...(i.detail?.gate?.undelivered ? { owed: true } : {}),
      ...(automationId ? { automationId } : {}),
      ...(i.detail?.interrupted ? { interrupted: i.detail.interrupted } : {}),
    }
  })
}

function machineOf(task: SerializedTask): { machine?: MachineTag } {
  const origin: (SerializedTask["origin"] & { stale?: boolean }) | undefined = task.origin
  if (!origin || origin.machineId === "local") return {}
  return { machine: { id: origin.machineId, label: origin.hostLabel, ...(origin.stale ? { stale: true } : {}) } }
}

interface RowStatusInput {
  readonly tasks: Readonly<Record<string, TaskStatus>>
  readonly liveness: boolean
}

export function remoteRowStatus(
  activity: ReadonlyMap<string, ActivityEntry>,
  status?: ReadonlyMap<string, TaskStatus>,
): RowStatusInput {
  const tasks: Record<string, TaskStatus> = {}
  for (const [taskId, entry] of activity) {
    const tabless = tabStatus({ activity: { state: entry.state as never, at: entry.at }, viewed: false })
    tasks[taskId] = { task: taskStatus({}, { tabless }), tabs: {} }
  }
  return { tasks: { ...tasks, ...Object.fromEntries(status ?? []) }, liveness: false }
}

function groupingInputs(status: RowStatusInput | null): {
  activity: Record<string, ActivityEntry> | null
  liveTaskIds: ReadonlySet<string> | null
} {
  if (!status) return { activity: null, liveTaskIds: null }
  const activity: Record<string, ActivityEntry> = {}
  const live = new Set<string>()
  for (const [taskId, { task, tabs }] of Object.entries(status.tasks)) {
    if (task.state) activity[taskId] = { state: task.state, at: task.since }
    if (Object.values(tabs).some((tab) => tab.alive)) live.add(taskId)
  }
  return { activity, liveTaskIds: status.liveness ? live : null }
}

export function taskRows(
  tasks: readonly SerializedTask[],
  status: RowStatusInput | null,
  engines: readonly EngineIdentityRow[],
  now: number,
  extras?: RowExtras,
): TaskRow[] {
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const orderOf = new Map(tasks.map((t, i) => [t.id, i]))
  const context = buildContext({
    repo: "",
    tasks,
    ...groupingInputs(status),
    attention: [],
    gates: [],
    notes: [],
    now,
    limit: Number.MAX_SAFE_INTEGER,
  })
  return context.tasks.flatMap((row): TaskRow[] => {
    const task = byId.get(row.taskId)
    if (!task) return []
    const pr = rollupPr(task)
    const changes = rowChanges(extras?.changes ?? null, task)
    const sessionPrs = sessionPrRows(task)
    const tokens = rowTokenChips(extras?.tokens, task.id, now)
    const chip = prChipKind(task)
    const daemon = status?.tasks[task.id]
    return [
      {
        id: task.id,
        title: task.title,
        label: extras?.labels?.get(task.id) ?? task.title,
        branch: task.branch,
        ownsBranch: workspaceCapabilities(task).ownsBranch,
        repo: task.repo,
        kind: task.kind ?? "task",
        status: task.status,
        group: row.group,
        rank: row.rank,
        activity: row.activity ? { ...row.activity, since: now - row.activity.forMs } : null,
        ...(daemon ? { rowStatus: daemon.task, tabStatus: daemon.tabs } : {}),
        engine: engineFor(task, engines, liveEngine(daemon?.tabs)),
        ...(task.model ? { model: task.model } : {}),
        pr: pr ? rowPr(pr) : null,
        ...(sessionPrs.length > 0 ? { sessionPrs } : {}),
        report: task.report ? { summary: task.report.summary ?? "", at: task.report.at } : null,
        deleting: task.deletion?.phase === "queued" || task.deletion?.phase === "running",
        pinned: task.pinned === true,
        ...(task.groupId ? { groupId: task.groupId } : {}),
        ...(task.groupTitle ? { groupTitle: task.groupTitle } : {}),
        ...(task.kept ? { kept: true } : {}),
        ...(task.autoFixCi
          ? {
              autoFixCi: {
                attempts: task.autoFixCi.attempts,
                ...(task.autoFixCi.stopped ? { stopped: true as const } : {}),
              },
            }
          : {}),
        ...(task.notes ? { notes: task.notes } : {}),
        ...(task.todos ? { todos: task.todos } : {}),
        ...(task.archived ? { archived: true } : {}),
        ...(task.routine ? { routine: true } : {}),
        ...(task.noProject ? { noProject: true } : {}),
        ...(task.connector ? { connector: task.connector } : {}),
        order: orderOf.get(task.id) ?? 0,
        createdAt: task.createdAt,
        updatedAt: task.updatedAt,
        ...machineOf(task),
        ...(task.workspace?.machine ? { workspaceOn: task.workspace.machine } : {}),
        ...(task.repoId ? { repoId: task.repoId } : {}),
        ...(task.extraRepos?.length ? { extraRepoCount: task.extraRepos.length } : {}),
        ...(task.parentTaskId ? { parentTaskId: task.parentTaskId } : {}),
        ...(task.dispatcher?.taskId ? { dispatcherTaskId: task.dispatcher.taskId } : {}),
        ...(task.baseRef ? { baseRef: task.baseRef } : {}),
        ...(task.sharesWorkspaceOf ? { sharesWorkspaceOf: task.sharesWorkspaceOf } : {}),
        ...(changes ? { changes } : {}),
        ...(tokens.length > 0 ? { rowTokens: tokens } : {}),
        prChip: chip,
        ...(task.hasPrompt || task.prompt !== undefined ? { hasPrompt: true } : {}),
        ...(task.scheduledStart ? { startsAt: task.scheduledStart.at } : {}),
        prChipStale: chip !== null && pr?.lastError !== undefined,
        ...(task.worktreePath ? { workspace: task.worktreePath } : { noWorktree: true as const }),
        ...(task.worktreeRemoved && !task.worktreePath ? { worktreeRemoved: true as const } : {}),
      },
    ]
  })
}

export function withBotConnector(tasks: readonly SerializedTask[]): SerializedTask[] {
  const bots = new Set(cachedListBots().map((bot) => bot.taskId))
  return tasks.map((task) => (!task.connector && bots.has(task.id) ? { ...task, connector: BOT_CONNECTOR } : task))
}
