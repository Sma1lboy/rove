import type { ActivityEntry } from "@sma1lboy/rove-api/cli/api/tabs/context-view.ts"
import type { ActiveGate, RowTokenMap, WorktreeChangesMap } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { RemoteAsks } from "@sma1lboy/rove-client/machines/hub.ts"
import { terminalTabsKey } from "@sma1lboy/rove-client/tabs/terminal-tabs-persist.ts"
import type { DiffRefs, PreviewScope } from "@sma1lboy/rove-client/worktree/review-read.ts"
import type { TurnRef } from "@sma1lboy/rove-client/worktree/turn-diff.ts"
import { sessionProtocol } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { type EngineStatus, detectEngineStatus } from "@sma1lboy/rove-core/engine/routing/engine-status.ts"
import { engineDisplayName } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import { engineExitFailure } from "@sma1lboy/rove-core/engine/session/start-failure.ts"
import { MUTED_TASKS_KEY, mutedTaskIds } from "@sma1lboy/rove-core/lib/pure/notify-state.ts"
import { isUnlistedCheckout } from "@sma1lboy/rove-core/lib/pure/worktree-only.ts"
import { getSavedRepos } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { loadStateFile } from "@sma1lboy/rove-core/state/store.ts"
import type { WireSplitNode } from "@sma1lboy/rove-core/tabs/split-wire.ts"
import type { TaskTabRow } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { isReopening } from "@sma1lboy/rove-core/tabs/terminal-tab-shapes.ts"
import { conversationTitle } from "@sma1lboy/rove-core/tabs/terminal-tab-split.ts"
import type { TerminalTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { EngineStartFailure } from "@sma1lboy/rove-core/types/start-failure.ts"
import { DEFAULT_TASK_VENDOR } from "@sma1lboy/rove-core/types/task.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type { AttentionInboxItem } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import type { PublishedRepo } from "@sma1lboy/rove-daemon/daemon/contracts/land-contracts.ts"
import type { LandResult } from "@sma1lboy/rove-daemon/daemon/contracts/land-contracts.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { TaskStatus } from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"
import { type PaneReader, farPaneReader, paneReader } from "./feeds/agent-pane.ts"
import { readLocalTabsBatch } from "./feeds/batch-tabs.ts"
import { farAsks } from "./feeds/far/asks.ts"
import { linkedCheckouts, withCodeThere } from "./feeds/far/code.ts"
import { gateRows } from "./feeds/gates.ts"
import { type NewTabRequest, newTabInvocation, validateHandoffTarget } from "./feeds/new-tab.ts"
import { rowLabels } from "./feeds/row-labels.ts"
import type { RowStatuses } from "./feeds/row-status.ts"
import {
  type EngineIdentityRow,
  attentionRows,
  remoteRowStatus,
  taskRows,
  withBotConnector,
} from "./feeds/task-rows.ts"
import { createBridgeApi } from "./ops/api.ts"
import { flag } from "./ops/args.ts"
import { taskOpDeps } from "./ops/tasks/tasks-shared.ts"
import type { BridgeApi } from "./ops/types.ts"
import { createDiffOps } from "./rove-ops-diff.ts"
import { type EngineQueryOptions, type EngineRow, createEngineCache } from "./rove-ops-engines.ts"
import {
  BridgeError,
  type DiffFileRow,
  type SplitNodeView,
  type TabRow,
  type TaskDeleted,
  type TaskRow,
  type TasksPayload,
} from "./transport/protocol.ts"

export type { EngineRow } from "./rove-ops-engines.ts"

export interface AgentPane {
  readonly taskId: string
  readonly tabId: string
  readonly leafId?: string
  readonly pid: number
  readonly command: readonly string[]
}

export interface RoveOps {
  tasks(): Promise<TasksPayload>
  engines(opts?: EngineQueryOptions): Promise<readonly EngineRow[]>
  repos(): Promise<readonly string[]>
  createTask(input: {
    repo: string
    engine?: string
    prompt?: string
    title?: string
    model?: string
    effort?: string
  }): Promise<{ taskId: string }>
  deleteTask(taskId: string, force: boolean, cascade?: boolean): Promise<TaskDeleted>
  landTask(
    taskId: string,
    strategy: "merge" | "squash",
  ): Promise<{
    landedOn: string
    commit: string
    worktree?: LandResult["worktree"]
    repos?: LandResult["repos"]
    published?: {
      branch: string
      prUrl: string | null
      prError: string | null
      repos?: readonly PublishedRepo[]
    }
  }>
  tabs(taskId: string): Promise<readonly TabRow[]>
  paneReader(pane: AgentPane): Promise<PaneReader>
  tabsBatch?(taskIds: readonly string[]): Promise<Readonly<Record<string, readonly TabRow[]>>>
  newTab(taskId: string, tab: NewTabRequest): Promise<{ tabId: string; taskId?: string }>
  closeTab(taskId: string, tabId: string): Promise<void>
  reviveTab(taskId: string, tabId: string, restartExited?: boolean): Promise<{ revived: boolean; resumed: boolean }>
  worktreeOf(taskId: string): Promise<string>
  viewedSession(taskId: string, tabId: string): { taskId: string; tabId: string; cwd: string } | null
  reopening?(taskId: string, tabId: string): boolean
  machineOf?(taskId: string): string | undefined
  diffFiles(taskId: string, fresh?: boolean): Promise<{ base: string | null; files: readonly DiffFileRow[] }>
  diffFile(
    taskId: string,
    path: string,
    scope: PreviewScope | "turn",
    ignoreWhitespace?: boolean,
    base?: string,
    content?: boolean,
    turn?: number,
  ): Promise<unknown>
  diffRefs(taskId: string): Promise<DiffRefs & { turns?: readonly TurnRef[] }>
  dismissAttention(taskId: string, tabId?: string, deliveryId?: string): Promise<void>
}

export function tabRows(
  rows: readonly TaskTabRow[],
  statuses?: RowStatuses[string]["tabs"],
  taskVendor?: string,
): TabRow[] {
  const nameOf = (vendor: string | null): string | null => (vendor ? engineDisplayName(vendor as VendorId) : null)
  return rows.map((t) => ({
    id: t.id,
    kind: t.kind,
    title: t.title ?? t.lastTitle ?? t.autoTitle,
    engineName: t.kind === "engine" ? nameOf(t.liveVendor ?? t.vendor ?? taskVendor ?? null) : null,
    engineProtocol:
      t.kind === "engine" && (t.liveVendor ?? t.vendor)
        ? sessionProtocol((t.liveVendor ?? t.vendor) as VendorId)
        : null,
    conversation:
      t.kind === "engine"
        ? conversationTitle(
            {
              ...t,
              kind: "engine",
              vendor: (t.vendor ?? undefined) as VendorId | undefined,
              liveVendor: (t.liveVendor ?? undefined) as VendorId | undefined,
            } as unknown as TerminalTab,
            (t.liveVendor ?? t.vendor ?? taskVendor ?? DEFAULT_TASK_VENDOR) as VendorId,
            t.liveTitle,
          )
        : null,
    alive: t.alive,
    engineAlive: t.engineAlive,
    ...(t.updating && { updating: t.updating }),
    ...(t.exit ? { exit: { code: t.exit.code, signal: t.exit.signal, ...exitFailure(t, taskVendor) } } : {}),
    ...(t.split ? { split: { activeLeafId: t.split.activeLeafId, root: splitView(t.split.root, nameOf) } } : {}),
    ...(t.viewOf ? { viewOf: t.viewOf } : {}),
    ...(t.rewinds ? { rewinds: t.rewinds } : {}),
    ...(statuses?.[t.id] ? { status: statuses[t.id] } : {}),
  }))
}

function exitFailure(tab: TaskTabRow, taskVendor?: string): { readonly failure?: EngineStartFailure } {
  if (tab.kind !== "engine" || !tab.exit) return {}
  const vendor = (tab.exit.vendor ?? tab.vendor ?? tab.liveVendor ?? taskVendor ?? DEFAULT_TASK_VENDOR) as VendorId
  const failure = engineExitFailure(vendor, tab.exit)
  return failure ? { failure } : {}
}

function splitView(node: WireSplitNode, nameOf: (vendor: string | null) => string | null): SplitNodeView {
  if (node.kind === "group") return { ...node, children: node.children.map((c) => splitView(c, nameOf)) }
  const { liveVendor, ...leaf } = node
  const engineName = nameOf(liveVendor ?? null)
  return engineName ? { ...leaf, engineName } : leaf
}

async function tryRead<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read()
  } catch {
    return null
  }
}

interface LiveRowSignals {
  changes(): WorktreeChangesMap | null
  tokens(): RowTokenMap
  gates(): readonly ActiveGate[]
  attention?(): readonly AttentionInboxItem[]
  rowStatus?(): RowStatuses | null
  local?(): readonly SerializedTask[]
  readState?(): Record<string, unknown>
  remote?(): readonly SerializedTask[]
  farArchives?(): NonNullable<TasksPayload["farArchives"]>
  remoteLive?(): {
    readonly activity: ReadonlyMap<string, ActivityEntry>
    readonly changes: WorktreeChangesMap | null
    readonly tokens: RowTokenMap
    readonly status?: ReadonlyMap<string, TaskStatus>
    readonly asks?: ReadonlyMap<string, RemoteAsks>
  }
}

async function buildTasksPayload(
  client: RoveDaemonClient,
  signals: LiveRowSignals | undefined,
  engineRows: readonly EngineIdentityRow[],
): Promise<TasksPayload> {
  const [{ tasks: listed }, inbox] = await Promise.all([
    signals?.local ? { tasks: signals.local() } : client.request<{ tasks: SerializedTask[] }>("task.list"),
    signals?.attention
      ? { items: signals.attention() }
      : tryRead(() => client.request<{ items: AttentionInboxItem[] }>("attention.list")),
  ])
  const tasks = withBotConnector(listed)
  const now = Date.now()
  const statuses = signals?.rowStatus?.() ?? null
  const localStatus = statuses ? { tasks: statuses, liveness: true } : null
  const remoteTasks = signals?.remote?.() ?? []
  const labels = rowLabels([...tasks, ...remoteTasks])
  const localExtras = signals ? { changes: signals.changes(), tokens: signals.tokens(), labels } : undefined
  const pushed = signals?.remoteLive?.()
  const remoteStatus = pushed ? remoteRowStatus(pushed.activity, pushed.status) : null
  const asks = farAsks(pushed?.asks, remoteTasks)
  const remoteExtras = pushed ? { changes: pushed.changes, tokens: pushed.tokens, labels } : undefined
  const muted = mutedTaskIds(signals?.readState?.()[MUTED_TASKS_KEY])
  const checkouts = taskRows(linkedCheckouts(tasks, remoteTasks), null, engineRows, now, remoteExtras)
  const rowsOf = (archived: boolean): TaskRow[] => {
    const pick = (list: readonly SerializedTask[]) =>
      list.filter((t) => (t.archived === true) === archived && !isUnlistedCheckout(t))
    const local = withCodeThere(taskRows(pick(tasks), localStatus, engineRows, now, localExtras), tasks, checkouts)
    const remote = taskRows(pick(remoteTasks), remoteStatus, engineRows, now, remoteExtras).map((row) => ({
      ...row,
      order: (row.order ?? 0) + tasks.length,
    }))
    return [...local, ...remote].map((row) => (muted.has(row.id) ? { ...row, muted: true as const } : row))
  }
  const archived = rowsOf(true)
  return {
    tasks: rowsOf(false),
    attention: [...attentionRows(inbox?.items ?? [], tasks), ...asks.attention],
    gates: [...gateRows(signals?.gates() ?? [], tasks), ...asks.gates],
    ...(archived.length > 0 ? { archived } : {}),
    ...(signals?.farArchives ? { farArchives: signals.farArchives() } : {}),
  }
}

async function readTabsBatch(
  client: RoveDaemonClient,
  api: BridgeApi,
  signals: LiveRowSignals | undefined,
  taskIds: readonly string[],
): Promise<Readonly<Record<string, readonly TabRow[]>>> {
  const localIds: string[] = []
  const remoteIds: string[] = []
  for (const id of taskIds) {
    if (api.machineOf?.(id) === undefined) localIds.push(id)
    else remoteIds.push(id)
  }
  const [local, remoteEntries] = await Promise.all([
    readLocalTabsBatch(client, localIds, signals?.rowStatus?.(), tabRows, signals?.local, signals?.readState),
    Promise.all(
      remoteIds.map(async (id): Promise<[string, TabRow[]] | null> => {
        try {
          const res = await api.verb<{ task?: { vendor?: string }; tabs?: readonly TaskTabRow[] }>("get-task", [
            flag("task-id", id),
          ])
          return [id, tabRows(res.tabs ?? [], signals?.remoteLive?.().status?.get(id)?.tabs, res.task?.vendor)]
        } catch {
          return null
        }
      }),
    ),
  ])
  const out: Record<string, TabRow[]> = { ...local }
  for (const entry of remoteEntries) if (entry) out[entry[0]] = entry[1]
  return out
}

function savedTab(taskId: string, tabId: string, readState?: () => Record<string, unknown>) {
  const snapshot = (readState ? readState() : loadStateFile())[terminalTabsKey(taskId)] as
    | { tabs?: TerminalTab[] }
    | undefined
  return snapshot?.tabs?.find((t) => t.id === tabId)
}

function readViewedSession(taskId: string, tabId: string, readState?: () => Record<string, unknown>) {
  const tab = savedTab(taskId, tabId, readState)
  return tab?.kind === "engine" && tab.ptyTask
    ? { taskId: tab.ptyTask.id, tabId: tab.ptyTask.tabId ?? "tab-1", cwd: tab.ptyTask.worktree }
    : null
}

async function runLandTask(api: BridgeApi, taskId: string, strategy: "merge" | "squash") {
  const code = api.codeOf?.(taskId)
  const res = await api.verb<{
    landedOn?: string
    commit?: string
    branch?: string
    pr?: { url: string } | null
    prError?: string
    repos?: readonly PublishedRepo[] | LandResult["repos"]
    othersUnread?: true
    worktree?: LandResult["worktree"]
  }>("land", [flag("task-id", code?.taskId ?? taskId), flag("strategy", strategy)], code?.machine)
  if (res.landedOn !== undefined)
    return {
      landedOn: res.landedOn,
      commit: res.commit ?? "",
      ...(res.worktree ? { worktree: res.worktree } : {}),
      ...(res.repos ? { repos: res.repos as LandResult["repos"] } : {}),
    }
  return {
    landedOn: res.pr?.url ?? `${res.branch ?? "branch"} (pushed)`,
    commit: "",
    published: {
      branch: res.branch ?? "",
      prUrl: res.pr?.url ?? null,
      prError: res.prError ?? null,
      ...(res.repos && res.repos.length > 1 ? { repos: res.repos as readonly PublishedRepo[] } : {}),
      ...(res.othersUnread ? { othersUnread: true } : {}),
    },
  }
}

export function createRoveOps(
  client: RoveDaemonClient,
  signals?: LiveRowSignals,
  api: BridgeApi = createBridgeApi(client),
  probeStatus: (id: VendorId) => Promise<EngineStatus | null> = (id) => tryRead(() => detectEngineStatus(id)),
): RoveOps {
  const { engines, offerable, cachedRows } = createEngineCache(api, probeStatus)
  let cachedLocalRef: readonly SerializedTask[] | null = null
  let cachedLocalMap = new Map<string, SerializedTask>()
  const localTaskById = (taskId: string): SerializedTask | undefined => {
    const list = signals?.local?.()
    if (!list) return undefined
    if (list !== cachedLocalRef) {
      cachedLocalRef = list
      cachedLocalMap = new Map(list.map((t) => [t.id, t]))
    }
    return cachedLocalMap.get(taskId)
  }
  const getTask = async (taskId: string): Promise<SerializedTask> => {
    if (api.machineOf?.(taskId) === undefined) {
      const local = localTaskById(taskId) ?? api.localTask?.(taskId)
      if (local) return local
      if (typeof client?.request === "function") {
        const res = await client.request<{ task: SerializedTask }>("task.get", { taskId })
        return res.task
      }
    }
    const res = await api.verb<{ task: SerializedTask }>("get-task", [flag("task-id", taskId)])
    return res.task
  }
  const worktreeOf = async (taskId: string): Promise<string> => {
    const task = await getTask(taskId)
    if (!task.worktreePath) throw new BridgeError("NO_WORKTREE", `task ${taskId} has no worktree yet`)
    return task.worktreePath
  }
  const diff = createDiffOps(api, getTask, signals ? () => signals.changes() : undefined)

  return {
    tasks: () => buildTasksPayload(client, signals, cachedRows()),
    engines,
    repos: async () => [...getSavedRepos()].sort(),

    async createTask({ repo, engine, prompt, title, model, effort }) {
      const argv = [flag("repo", repo)]
      if (engine) argv.push(flag("command", engine))
      if (model) argv.push(flag("model", model))
      if (effort) argv.push(flag("effort", effort))
      if (title) argv.push(flag("title", title))
      if (prompt) argv.push(flag("prompt", prompt))
      const res = await api.verb<{ taskId: string }>("add", argv)
      if (engine) taskOpDeps.rememberEngine(engine)
      return { taskId: res.taskId }
    },

    async deleteTask(taskId, force, cascade) {
      const argv = [flag("task-id", taskId), "--wait"]
      if (force) argv.push("--force")
      if (cascade) argv.push("--cascade")
      const res = await api.verb<Partial<TaskDeleted> & { queued?: boolean }>("delete", argv)
      return {
        status: res.status ?? (res.queued ? "queued" : "removed"),
        ...(res.checkpointsLeft ? { checkpointsLeft: res.checkpointsLeft } : {}),
      }
    },

    landTask: (taskId, strategy) => runLandTask(api, taskId, strategy),

    async tabs(taskId) {
      if (signals?.local && api.machineOf?.(taskId) === undefined) {
        const batch = await readLocalTabsBatch(
          client,
          [taskId],
          signals.rowStatus?.(),
          tabRows,
          signals.local,
          signals.readState,
        )
        const rows = batch[taskId]
        if (rows) return rows
      }
      const res = await api.verb<{ task?: { vendor?: string }; tabs?: readonly TaskTabRow[] }>("get-task", [
        flag("task-id", taskId),
      ])
      const status = signals?.remoteLive?.().status?.get(taskId) ?? signals?.rowStatus?.()?.[taskId]
      return tabRows(res.tabs ?? [], status?.tabs, res.task?.vendor)
    },

    async paneReader({ taskId, tabId, leafId, pid, command }) {
      if (api.machineOf?.(taskId) === undefined) return paneReader(pid, command)
      const far = await api.verb<{ task?: { command?: string }; tabs?: readonly TaskTabRow[] }>("get-task", [
        flag("task-id", taskId),
      ])
      return farPaneReader(far.tabs ?? [], far.task?.command, tabId, leafId)
    },

    tabsBatch: (taskIds) => readTabsBatch(client, api, signals, taskIds),

    async newTab(taskId, tab) {
      if (tab.kind === "handoff") validateHandoffTarget(tab, tab.engine ? await offerable(tab.engine) : undefined)
      const call = newTabInvocation(taskId, tab)
      const res = await api.verb<{ tabId?: string; session?: string; taskId?: string; childTaskId?: string }>(
        call.verb,
        call.argv,
      )
      const tabId = res.tabId ?? res.session?.split("::")[1]
      if (!tabId) throw new BridgeError("SESSION_FAILED", "the new tab did not report its session")
      const child = call.verb === "add" ? (res.taskId !== taskId ? res.taskId : undefined) : res.childTaskId
      if (tab.kind !== "handoff" && tab.engine && api.machineOf?.(taskId) === undefined) {
        const task = await tryRead(() => getTask(taskId))
        if (task) taskOpDeps.rememberEngine(tab.engine)
      }
      return { tabId, ...(child ? { taskId: child } : {}) }
    },

    async closeTab(taskId, tabId) {
      await api.verb<unknown>("tab-close", [flag("task-id", taskId), flag("tab", tabId)])
    },

    async reviveTab(taskId, tabId, restartExited) {
      const res = await api.verb<{ revived: boolean; resumed: boolean }>("tab-revive", [
        flag("task-id", taskId),
        flag("tab", tabId),
        ...(restartExited ? ["--restart-exited"] : []),
      ])
      return { revived: res.revived, resumed: res.resumed }
    },

    worktreeOf,
    viewedSession: (taskId, tabId) => readViewedSession(taskId, tabId, signals?.readState),
    reopening: (taskId, tabId) => {
      const tab = savedTab(taskId, tabId, signals?.readState)
      return tab !== undefined && isReopening(tab)
    },
    machineOf: (taskId) => api.machineOf?.(taskId),
    ...diff,

    async dismissAttention(taskId, tabId, deliveryId) {
      await api.rpc("attention.dismiss", {
        taskId,
        ...(tabId ? { tabId } : {}),
        ...(deliveryId ? { deliveryId } : {}),
      })
    },
  }
}

export { attentionRows, engineFor, remoteRowStatus, taskRows, type RowExtras } from "./feeds/task-rows.ts"
