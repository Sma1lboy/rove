import { setTimeout as delay } from "node:timers/promises"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { readActivityRegistry } from "@sma1lboy/rove-api/cli/api/activity-view.ts"
import { loadContext } from "@sma1lboy/rove-api/cli/api/handlers-context.ts"
import { ptyScopeOf } from "@sma1lboy/rove-api/cli/api/pty-scope.ts"
import { defaultApiRuntime } from "@sma1lboy/rove-api/cli/api/runtime.ts"
import { ApiError } from "@sma1lboy/rove-api/cli/api/types.ts"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { ensureModEnginesLoaded } from "@sma1lboy/rove-core/engine/mod-engines.ts"
import { getSavedRepos } from "@sma1lboy/rove-core/state/repos.ts"
import { taskEngineArgv } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { Automation, AutomationRun, Gate } from "@sma1lboy/rove-daemon/daemon/contracts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/protocol"
import type { AgentStatus, RoveOps, TaskRef } from "./commands.ts"

const STATUS_TASK_LIMIT = 500
const REVIVE_WAIT_MS = 5_000
const REVIVE_POLL_MS = 200
const REVIVABLE_CODES = new Set(["ENGINE_NOT_RUNNING", "TAB_NOT_FOUND"])
const FAILURE_STATES = new Set(["dead", "rate_limited", "error", "permission_needed"])

function normalizeState(raw: string | undefined): AgentStatus["state"] {
  switch (raw) {
    case "running":
    case "idle":
    case "turn_complete":
    case "dead":
    case "rate_limited":
    case "error":
    case "permission_needed":
      return raw
    default:
      return "idle"
  }
}

function stringField(value: unknown, key: string): string | undefined {
  if (value && typeof value === "object" && key in value) {
    const field: unknown = Reflect.get(value, key)
    if (typeof field === "string") return field
  }
  return undefined
}

async function liveTasks(client: DaemonRpc): Promise<SerializedTask[]> {
  const { tasks } = await client.request<{ tasks: SerializedTask[] }>("task.list")
  return tasks.filter((t) => t.deletion?.phase !== "queued" && t.deletion?.phase !== "running")
}

async function deliverToTask(
  client: DaemonRpc,
  invoke: typeof invokeVerb,
  taskId: string,
  tab: string | undefined,
  prompt: string,
): Promise<{ readonly tab?: string; readonly started: boolean }> {
  const result = await invoke(
    "send",
    ["--task-id", taskId, ...(tab ? ["--tab", tab, "--respawn"] : []), "--plain", "--prompt", prompt],
    { client },
  )
  if (result && typeof result === "object" && Reflect.get(result, "delivered") === false) {
    throw new Error(stringField(result, "reason") ?? "the engine did not take the message")
  }
  const session = stringField(result, "session")
  const landedTab = session?.split("::")[1]
  const started = Boolean(
    result &&
      typeof result === "object" &&
      (Reflect.get(result, "started") === true || Reflect.get(result, "respawned") === true),
  )
  return { ...(landedTab ? { tab: landedTab } : {}), started }
}

export interface CreateRoveOpsOptions {
  readonly invoke?: typeof invokeVerb
  readonly reviveWaitMs?: number
  readonly revivePollMs?: number
  readonly taskTabs?: typeof defaultApiRuntime.taskTabs
}

export function createRoveOps(client: DaemonRpc, options: CreateRoveOpsOptions = {}): RoveOps {
  const invoke = options.invoke ?? invokeVerb
  const reviveWaitMs = options.reviveWaitMs ?? REVIVE_WAIT_MS
  const revivePollMs = options.revivePollMs ?? REVIVE_POLL_MS
  const taskTabs = options.taskTabs ?? defaultApiRuntime.taskTabs

  async function engineAlive(taskId: string, tab: string): Promise<boolean | null> {
    const got = await client.request<{ task: SerializedTask }>("task.get", { taskId }).catch(() => null)
    if (!got?.task) return null
    const tabs = await taskTabs(taskId, taskEngineArgv(got.task), await ptyScopeOf(client, got.task))
    if (tabs.running === null) return null
    const row = tabs.tabs.find((t) => t.id === tab)
    if (!row || row.alive !== true) return false
    return row.kind === "engine" ? (row.engineAlive ?? null) : true
  }
  return {
    status: async (repo) => {
      const { payload, gatesUnreadable } = await loadContext(client, defaultApiRuntime, {
        repo,
        limit: STATUS_TASK_LIMIT,
      })
      return { ...payload, gatesUnreadable }
    },

    tasks: async (): Promise<TaskRef[]> =>
      (await liveTasks(client)).map((t) => ({ id: t.id, title: t.title, repo: t.repo })),

    repos: async () => [
      ...new Set([...getSavedRepos(), ...(await liveTasks(client)).filter((t) => !t.connector).map((t) => t.repo)]),
    ],

    send: async (taskId, tab, prompt) => {
      try {
        return await deliverToTask(client, invoke, taskId, tab, prompt)
      } catch (err) {
        if (!tab || !(err instanceof ApiError) || !REVIVABLE_CODES.has(err.code)) throw err
      }
      await invoke("tab-revive", ["--task-id", taskId, "--tab", tab, "--restart-exited"], { client })
      const deadline = Date.now() + reviveWaitMs
      for (;;) {
        try {
          const delivered = await deliverToTask(client, invoke, taskId, tab, prompt)
          return { ...delivered, started: true }
        } catch (err) {
          if (!(err instanceof ApiError) || err.code !== "ENGINE_NOT_RUNNING" || Date.now() >= deadline) throw err
          await delay(revivePollMs, undefined, { ref: false })
        }
      }
    },

    gates: async () => {
      const { gates } = await client.request<{ gates: Gate[] }>("gate.list", { status: "open" })
      return gates
    },

    answerGate: async (gateId, { option, text }) => {
      const res = await client.request<{ delivered?: boolean }>("gate.answer", {
        gateId,
        ...(option ? { option } : {}),
        ...(text ? { text } : {}),
        by: "weixin",
      })
      return { delivered: res.delivered === true }
    },

    notifyingRoutineRuns: async () => {
      const { automations } = await client.request<{ automations: Automation[] }>("automation.list")
      return await Promise.all(
        automations
          .filter((a) => a.notify)
          .map(async (a) => {
            const { runs } = await client.request<{ runs: AutomationRun[] }>("automation.runs", { id: a.id })
            return { id: a.id, name: a.name, runs }
          }),
      )
    },

    openAgentTask: async (dir, title) => {
      const { taskId } = await client.request<{ taskId: string }>("task.openDir", { dir })
      await client.request("task.rename", { taskId, title })
      await client.request("task.pin", { taskId, pinned: true })
      return { taskId }
    },

    markConnector: async (taskId) => {
      await client.request("task.connector", { taskId, connector: "weixin" })
    },

    newConversation: async (taskId, prompt) => {
      const result = await invokeVerb("add", ["--parent", taskId, "--no-worktree", "--prompt", prompt], { client })
      const tab = stringField(result, "session")?.split("::")[1]
      if (!tab) throw new Error("add returned no tab")
      return { tab }
    },

    taskRunning: async (taskId) => {
      const { payload } = await loadContext(client, defaultApiRuntime, { repo: null, limit: STATUS_TASK_LIMIT })
      return payload.tasks.find((t) => t.taskId === taskId)?.activity?.state === "running"
    },

    agentStatus: async (taskId, tab) => {
      const registry = await readActivityRegistry(client)
      const entry = tab ? registry?.tabs[taskId]?.[tab] : registry?.tasks[taskId]
      const detail = entry?.detail?.note ?? entry?.detail?.failure
      const withDetail = detail ? { detail } : {}
      const staleableDeath = entry?.state === "dead"
      if (entry && FAILURE_STATES.has(entry.state) && !staleableDeath) {
        return { state: normalizeState(entry.state), at: entry.at, ...withDetail }
      }
      const alive = tab ? await engineAlive(taskId, tab) : null
      if (alive === false || (alive === null && staleableDeath)) {
        return staleableDeath ? { state: "dead", at: entry.at, ...withDetail } : { state: "dead", at: Date.now() }
      }
      if (staleableDeath) return { state: "idle" }
      return {
        state: normalizeState(entry?.state),
        ...(entry?.at !== undefined ? { at: entry.at } : {}),
        ...withDetail,
      }
    },

    clearReport: async (deliveryId) => {
      await invokeVerb("attention-dismiss", ["--delivery", deliveryId], { client })
    },

    add: async (repo, prompt) => {
      ensureModEnginesLoaded()
      const result = await invokeVerb("add", ["--repo", repo, "--prompt", prompt], { client })
      const taskId = stringField(result, "taskId")
      if (!taskId) throw new Error("add returned no task id")
      return { taskId }
    },
  }
}
