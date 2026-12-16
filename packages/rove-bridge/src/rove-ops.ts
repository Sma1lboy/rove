import { isAbsolute, normalize } from "node:path"
import type { ActivityEntry } from "@sma1lboy/rove-api/cli/api/context-view.ts"
import type { ActiveGate, RowTokenMap, WorktreeChangesMap } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { terminalTabsKey } from "@sma1lboy/rove-client/tabs/terminal-tabs-persist.ts"
import {
  type DiffRefs,
  type PreviewScope,
  type WorktreeDiff,
  checkRef,
  worktreeDiff,
  worktreeRefs,
} from "@sma1lboy/rove-client/worktree/review-read.ts"
import { type TurnRef, worktreeTurnDiff, worktreeTurns } from "@sma1lboy/rove-client/worktree/turn-diff.ts"
import { type BotRecord, listBots } from "@sma1lboy/rove-core/bots/store.ts"
import { resetAvailableVendorsCache } from "@sma1lboy/rove-core/engine/account-detect.ts"
import { CONTRIB_ENGINE_IDS } from "@sma1lboy/rove-core/engine/contrib-engines.ts"
import { engineOfferable } from "@sma1lboy/rove-core/engine/engine-health.ts"
import { describePreset, listEnginePresets, sessionProtocol } from "@sma1lboy/rove-core/engine/engine-presets.ts"
import { type EngineStatus, detectEngineStatus } from "@sma1lboy/rove-core/engine/engine-status.ts"
import { engineDisplayName } from "@sma1lboy/rove-core/engine/interactive-command.ts"
import { type EngineIcon, engineEntry } from "@sma1lboy/rove-core/engine/registry.ts"
import { ApiError } from "@sma1lboy/rove-core/lib/api-error.ts"
import { isUnlistedCheckout } from "@sma1lboy/rove-core/lib/worktree-only.ts"
import { isRemoteWorkspace } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { getSavedRepos, inEngineOrder } from "@sma1lboy/rove-core/state/repos.ts"
import { loadStateFile } from "@sma1lboy/rove-core/state/store.ts"
import type { WireSplitNode } from "@sma1lboy/rove-core/tabs/split-wire.ts"
import type { TaskTabRow } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { conversationTitle } from "@sma1lboy/rove-core/tabs/terminal-tab-split.ts"
import type { TerminalTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { DEFAULT_TASK_VENDOR } from "@sma1lboy/rove-core/types/task.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { resolveBase } from "@sma1lboy/rove-core/worktree/git-status.ts"
import { loadFileContent, loadPreviewData } from "@sma1lboy/rove-core/worktree/preview-core.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client"
import type { AttentionInboxItem } from "@sma1lboy/rove-daemon/daemon/contracts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/protocol"
import { readLocalTabsBatch } from "./batch-tabs.ts"
import { gateRows } from "./gates.ts"
import { type NewTabRequest, newTabInvocation, validateHandoffTarget } from "./new-tab.ts"
import { createBridgeApi } from "./ops/api.ts"
import { flag } from "./ops/args.ts"
import { taskOpDeps } from "./ops/tasks-shared.ts"
import type { BridgeApi } from "./ops/types.ts"
import {
  BridgeError,
  type DiffFileRow,
  type SplitNodeView,
  type TabRow,
  type TaskRow,
  type TasksPayload,
} from "./protocol.ts"
import { rowLabels } from "./row-labels.ts"
import type { RowStatuses } from "./row-status.ts"
import { type EngineIdentityRow, attentionRows, remoteRowStatus, taskRows, withBotConnector } from "./task-rows.ts"

export interface EngineRow {
  readonly id: string
  readonly name: string
  readonly command: string
  readonly protocol: string
  readonly builtin: boolean
  readonly enabled: boolean
  readonly installed?: boolean
  readonly models?: ReadonlyArray<{ readonly id: string; readonly label?: string }> | null
  readonly effortLevels?: readonly string[]
  readonly acceptsModel?: boolean
  readonly ready?: boolean
  readonly icon?: EngineIcon & { readonly image?: string }
}

interface EngineQueryOptions {
  readonly fresh?: boolean
  readonly maxAgeMs?: number
  readonly all?: boolean
}

export interface RoveOps {
  tasks(): Promise<TasksPayload>
  engines(opts?: EngineQueryOptions): Promise<readonly EngineRow[]>
  repos(): Promise<readonly string[]>
  createTask(input: { repo: string; engine?: string; prompt?: string; title?: string }): Promise<{ taskId: string }>
  deleteTask(taskId: string, force: boolean, cascade?: boolean): Promise<{ status: string }>
  landTask(
    taskId: string,
    strategy: "merge" | "squash",
  ): Promise<{
    landedOn: string
    commit: string
    published?: { branch: string; prUrl: string | null; prError: string | null }
  }>
  tabs(taskId: string): Promise<readonly TabRow[]>
  tabsBatch?(taskIds: readonly string[]): Promise<Readonly<Record<string, readonly TabRow[]>>>
  newTab(taskId: string, tab: NewTabRequest): Promise<{ tabId: string; taskId?: string }>
  closeTab(taskId: string, tabId: string): Promise<void>
  reviveTab(taskId: string, tabId: string, restartExited?: boolean): Promise<{ revived: boolean; resumed: boolean }>
  worktreeOf(taskId: string): Promise<string>
  viewedSession(taskId: string, tabId: string): { taskId: string; tabId: string; cwd: string } | null
  machineOf?(taskId: string): string | undefined
  diffFiles(taskId: string): Promise<{ base: string | null; files: readonly DiffFileRow[] }>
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

export function tabRows(rows: readonly TaskTabRow[], statuses?: RowStatuses[string]["tabs"]): TabRow[] {
  const nameOf = (vendor: string | null): string | null => (vendor ? engineDisplayName(vendor as VendorId) : null)
  return rows.map((t) => ({
    id: t.id,
    kind: t.kind,
    title: t.title ?? t.lastTitle ?? t.autoTitle,
    engineName: t.kind === "engine" ? nameOf(t.liveVendor ?? t.vendor) : null,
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
            (t.liveVendor ?? t.vendor ?? DEFAULT_TASK_VENDOR) as VendorId,
            t.liveTitle,
          )
        : null,
    alive: t.alive,
    engineAlive: t.engineAlive,
    ...(t.exit ? { exit: { code: t.exit.code, signal: t.exit.signal } } : {}),
    ...(t.split ? { split: { activeLeafId: t.split.activeLeafId, root: splitView(t.split.root, nameOf) } } : {}),
    ...(t.viewOf ? { viewOf: t.viewOf } : {}),
    ...(statuses?.[t.id] ? { status: statuses[t.id] } : {}),
  }))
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

const ENGINE_CACHE_MS = 60_000

function stringList(raw: unknown): readonly string[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
}

function knownEngineRows(): readonly EngineIdentityRow[] {
  const presets = [...listEnginePresets()]
  const seen = new Set(presets.map((p) => p.id))
  for (const id of CONTRIB_ENGINE_IDS) {
    if (!seen.has(id)) presets.push(describePreset(id))
  }
  return presets
}

interface LiveRowSignals {
  changes(): WorktreeChangesMap | null
  tokens(): RowTokenMap
  gates(): readonly ActiveGate[]
  rowStatus?(): RowStatuses | null
  local?(): readonly SerializedTask[]
  inboxStamp?(): number
  remote?(): readonly SerializedTask[]
  remoteLive?(): {
    readonly activity: ReadonlyMap<string, ActivityEntry>
    readonly changes: WorktreeChangesMap | null
    readonly tokens: RowTokenMap
  }
}

export function createRoveOps(
  client: RoveDaemonClient,
  signals?: LiveRowSignals,
  api: BridgeApi = createBridgeApi(client),
  probeStatus: (id: VendorId) => Promise<EngineStatus | null> = (id) => tryRead(() => detectEngineStatus(id)),
): RoveOps {
  let inboxCache: { key: string; rows: ReadonlySet<string> } | null = null
  const inboxBotRows = async (tasks: readonly SerializedTask[], bots: readonly BotRecord[]) => {
    const inbox = tasks.filter((t) => t.connector === "inbox" && !t.archived).map((t) => t.id)
    if (inbox.length === 0) return new Set<string>()
    const key = [
      signals?.inboxStamp?.() ?? 0,
      inbox.join(","),
      bots.map((b) => `${b.id}:${b.createdAt}:${b.paused === true}`).join(","),
    ].join("|")
    if (inboxCache?.key !== key) {
      const reply = await tryRead(() => client.request<{ rows: string[] }>("inbox.botRows"))
      inboxCache = { key, rows: new Set(reply?.rows ?? []) }
    }
    return inboxCache.rows
  }
  let engineCache: { at: number; freshAt: number; engines: readonly Omit<EngineRow, "enabled">[] } | null = null
  let engineLoad: { fresh: boolean; promise: Promise<readonly Omit<EngineRow, "enabled">[]> } | null = null

  const engines = async (opts?: EngineQueryOptions): Promise<readonly EngineRow[]> => {
    const forceFresh = opts?.fresh === true
    const wantFresh = forceFresh || opts?.maxAgeMs !== undefined
    const maxAge = opts?.maxAgeMs ?? (forceFresh ? 0 : ENGINE_CACHE_MS)
    const now = Date.now()
    const stamp = engineCache ? (wantFresh ? engineCache.freshAt : engineCache.at) : 0
    let rows: readonly Omit<EngineRow, "enabled">[]
    if (engineCache && maxAge > 0 && now - stamp < maxAge) {
      rows = engineCache.engines
    } else if (engineLoad && (!wantFresh || engineLoad.fresh)) {
      rows = await engineLoad.promise
    } else {
      const entry = { fresh: wantFresh, promise: Promise.resolve<readonly Omit<EngineRow, "enabled">[]>([]) }
      entry.promise = loadEngines(wantFresh).finally(() => {
        if (engineLoad === entry) engineLoad = null
      })
      engineLoad = entry
      rows = await entry.promise
    }
    const state = loadStateFile()
    const off = stringList(state.disabledEngineIds)
    const custom = stringList(state.customEngineIds)
    const order = stringList(state.engineOrder)
    const mapped = inEngineOrder(rows, order, (row) => row.id).map((row) => {
      const image = state[`engineIcon.${row.id}`]
      const icon =
        typeof image === "string" ? { viewBox: row.icon?.viewBox ?? "0 0 14 14", paths: [], image } : row.icon
      const enabled = engineOfferable({
        installed: row.installed,
        custom: custom.includes(row.id),
        disabled: off.includes(row.id),
      })
      return { ...row, enabled, ...(icon ? { icon } : {}) }
    })
    return opts?.all === true ? mapped : mapped.filter((row) => row.enabled)
  }

  const loadEngines = async (fresh: boolean): Promise<readonly Omit<EngineRow, "enabled">[]> => {
    resetAvailableVendorsCache()
    const res = await api.verb<{ engines: ReadonlyArray<Omit<EngineRow, "enabled">> }>("engine-list", [])
    const rows = await Promise.all(
      res.engines.map(async ({ id, name, command, protocol, builtin, models }) => {
        const status = await probeStatus(id as VendorId)
        return {
          id,
          name,
          command,
          protocol,
          builtin,
          models: models ?? null,
          effortLevels: [...(engineEntry(protocol).effortLevels ?? [])],
          acceptsModel: engineEntry(protocol).modelArgv !== undefined,
          ...(engineEntry(protocol).icon ? { icon: engineEntry(protocol).icon } : {}),
          ...(status
            ? {
                installed: status.binary.found,
                ready: status.binary.found && status.account?.kind !== "none",
              }
            : {}),
        }
      }),
    )
    const at = Date.now()
    engineCache = { at, freshAt: fresh ? at : (engineCache?.freshAt ?? 0), engines: rows }
    return rows
  }

  const getTask = async (taskId: string): Promise<SerializedTask> => {
    const res = await api.verb<{ task: SerializedTask }>("get-task", [flag("task-id", taskId)])
    return res.task
  }

  const worktreeOf = async (taskId: string): Promise<string> => {
    const task = await getTask(taskId)
    if (!task.worktreePath) throw new BridgeError("NO_WORKTREE", `task ${taskId} has no worktree yet`)
    return task.worktreePath
  }

  return {
    async tasks() {
      const [{ tasks: listed }, inbox] = await Promise.all([
        signals?.local ? { tasks: signals.local() } : client.request<{ tasks: SerializedTask[] }>("task.list"),
        tryRead(() => client.request<{ items: AttentionInboxItem[] }>("attention.list")),
      ])
      const bots = listBots()
      const tasks = withBotConnector(listed, bots)
      const toBot = await inboxBotRows(tasks, bots)
      const engineRows = engineCache?.engines ?? knownEngineRows()
      const now = Date.now()
      const statuses = signals?.rowStatus?.() ?? null
      const localStatus = statuses ? { tasks: statuses, liveness: true } : null
      const remoteTasks = signals?.remote?.() ?? []
      const labels = rowLabels([...tasks, ...remoteTasks])
      const localExtras = signals ? { changes: signals.changes(), tokens: signals.tokens(), labels } : undefined
      const pushed = signals?.remoteLive?.()
      const remoteStatus = pushed ? remoteRowStatus(pushed.activity) : null
      const remoteExtras = pushed ? { changes: pushed.changes, tokens: pushed.tokens, labels } : undefined
      const rowsOf = (archived: boolean): TaskRow[] => {
        const pick = (list: readonly SerializedTask[]) =>
          list.filter((t) => (t.archived === true) === archived && !isUnlistedCheckout(t))
        const local = taskRows(pick(tasks), localStatus, engineRows, now, localExtras).map((row) =>
          toBot.has(row.id) ? { ...row, inboxBot: true as const } : row,
        )
        const remote = taskRows(pick(remoteTasks), remoteStatus, engineRows, now, remoteExtras).map((row) => ({
          ...row,
          order: (row.order ?? 0) + tasks.length,
        }))
        return [...local, ...remote]
      }
      const archived = rowsOf(true)
      return {
        tasks: rowsOf(false),
        attention: attentionRows(inbox?.items ?? [], tasks),
        gates: gateRows(signals?.gates() ?? [], tasks),
        ...(archived.length > 0 ? { archived } : {}),
      }
    },

    engines,

    async repos() {
      return [...getSavedRepos()].sort()
    },

    async createTask({ repo, engine, prompt, title }) {
      const argv = [flag("repo", repo)]
      if (engine) argv.push(flag("command", engine))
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
      const res = await api.verb<{ status?: string; queued?: boolean }>("delete", argv)
      return { status: res.status ?? (res.queued ? "queued" : "removed") }
    },

    async landTask(taskId, strategy) {
      const res = await api.verb<{
        landedOn?: string
        commit?: string
        branch?: string
        pr?: { url: string } | null
        prError?: string
      }>("land", [flag("task-id", taskId), flag("strategy", strategy)])
      if (res.landedOn !== undefined) return { landedOn: res.landedOn, commit: res.commit ?? "" }
      return {
        landedOn: res.pr?.url ?? `${res.branch ?? "branch"} (pushed)`,
        commit: "",
        published: { branch: res.branch ?? "", prUrl: res.pr?.url ?? null, prError: res.prError ?? null },
      }
    },

    async tabs(taskId) {
      const res = await api.verb<{ tabs?: readonly TaskTabRow[] }>("get-task", [flag("task-id", taskId)])
      return tabRows(res.tabs ?? [], signals?.rowStatus?.()?.[taskId]?.tabs)
    },

    async tabsBatch(taskIds) {
      const localIds: string[] = []
      const remoteIds: string[] = []
      for (const id of taskIds) {
        if (api.machineOf?.(id) === undefined) localIds.push(id)
        else remoteIds.push(id)
      }
      const [local, remoteEntries] = await Promise.all([
        readLocalTabsBatch(client, localIds, signals?.rowStatus?.(), tabRows),
        Promise.all(
          remoteIds.map(async (id): Promise<[string, TabRow[]] | null> => {
            try {
              const res = await api.verb<{ tabs?: readonly TaskTabRow[] }>("get-task", [flag("task-id", id)])
              return [id, tabRows(res.tabs ?? [], signals?.rowStatus?.()?.[id]?.tabs)]
            } catch {
              return null
            }
          }),
        ),
      ])
      const out: Record<string, TabRow[]> = { ...local }
      for (const entry of remoteEntries) if (entry) out[entry[0]] = entry[1]
      return out
    },

    async newTab(taskId, tab) {
      if (tab.kind === "handoff") validateHandoffTarget(tab, await engines({ fresh: true }))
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

    viewedSession(taskId, tabId) {
      const snapshot = loadStateFile()[terminalTabsKey(taskId)] as { tabs?: TerminalTab[] } | undefined
      const tab = snapshot?.tabs?.find((t) => t.id === tabId)
      return tab?.kind === "engine" && tab.ptyTask
        ? { taskId: tab.ptyTask.id, tabId: tab.ptyTask.tabId ?? "tab-1", cwd: tab.ptyTask.worktree }
        : null
    },

    machineOf: (taskId) => api.machineOf?.(taskId),

    async diffFiles(taskId) {
      if (api.machineOf?.(taskId)) {
        return api.verb<WorktreeDiff>("worktree-diff", [flag("task-id", taskId)]).catch((err: unknown) => {
          if (err instanceof BridgeError && err.code === "NO_WORKTREE") return { base: null, files: [] }
          throw err
        })
      }
      const task = await getTask(taskId)
      if (!task.worktreePath) return { base: null, files: [] }
      if (isRemoteWorkspace(task.worktreePath))
        return api.verb<WorktreeDiff>("worktree-diff", [flag("task-id", taskId)])
      return worktreeDiff(task.worktreePath, task.prStatus?.baseRef)
    },

    async diffRefs(taskId) {
      if (api.machineOf?.(taskId)) return api.verb<DiffRefs>("worktree-refs", [flag("task-id", taskId)])
      const task = await getTask(taskId)
      if (!task.worktreePath) throw new BridgeError("NO_WORKTREE", `task ${taskId} has no worktree yet`)
      if (isRemoteWorkspace(task.worktreePath)) return api.verb<DiffRefs>("worktree-refs", [flag("task-id", taskId)])
      const [refs, turns] = await Promise.all([
        worktreeRefs(task.worktreePath),
        worktreeTurns(task.worktreePath, task.sharesWorkspaceOf ?? task.id),
      ])
      return { ...refs, turns }
    },
    async diffFile(taskId, path, scope, ignoreWhitespace, ref, content, turn) {
      if (isAbsolute(path) || normalize(path).split(/[\\/]/).includes("..")) {
        throw new BridgeError("BAD_ARGS", "path must be relative to the worktree")
      }
      if (ref !== undefined && scope !== "task")
        throw new BridgeError("BAD_ARGS", "base only applies to the task scope")
      const viaVerb = () =>
        api.verb<unknown>("worktree-diff-file", [
          flag("task-id", taskId),
          flag("path", path),
          flag("scope", scope),
          ...(ref !== undefined ? [flag("base", ref)] : []),
          ...(turn !== undefined ? [flag("turn", String(turn))] : []),
          ...(ignoreWhitespace ? ["--ignore-whitespace"] : []),
        ])
      if (api.machineOf?.(taskId)) return viaVerb()
      const task = await getTask(taskId)
      if (!task.worktreePath) throw new BridgeError("NO_WORKTREE", `task ${taskId} has no worktree yet`)
      if (isRemoteWorkspace(task.worktreePath)) return viaVerb()
      const opts = { ignoreWhitespace: ignoreWhitespace === true }
      if (scope === "turn") {
        return worktreeTurnDiff(task.worktreePath, task.sharesWorkspaceOf ?? task.id, path, {
          ...opts,
          ...(turn !== undefined ? { turn } : {}),
        }).catch((err: unknown) => {
          throw err instanceof ApiError ? new BridgeError(err.code, err.message) : err
        })
      }
      if (scope === "working" && content) return loadFileContent(task.worktreePath, path)
      if (scope === "working") return loadPreviewData(task.worktreePath, path, undefined, opts)
      let base: string | null
      if (ref !== undefined) {
        base = await checkRef(task.worktreePath, ref)
        if (!base) throw new BridgeError("BAD_REF", `${ref} is not a commit in this repository`)
      } else base = await resolveBase(task.worktreePath, task.prStatus?.baseRef)
      if (!base) throw new BridgeError("NO_BASE", "could not resolve a base branch for this task")
      return loadPreviewData(task.worktreePath, path, scope === "task" ? { base, working: true } : { base }, opts)
    },

    async dismissAttention(taskId, tabId, deliveryId) {
      await client.request("attention.dismiss", {
        taskId,
        ...(tabId ? { tabId } : {}),
        ...(deliveryId ? { deliveryId } : {}),
      })
    },
  }
}

export { attentionRows, engineFor, remoteRowStatus, taskRows, type RowExtras } from "./task-rows.ts"
