import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { resolveCommandProtocol } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { withDeliveryLock } from "@sma1lboy/rove-core/engine/session/delivery-lock.ts"
import { PLACEHOLDER_TASK_TITLE } from "@sma1lboy/rove-core/orchestrator/title.ts"
import { readDaemonTabs, taskEngineArgv } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { dispatcherEnvPayload } from "../runtime/dispatcher.ts"
import { ptyScopeOf } from "../tabs/pty-scope.ts"
import { ApiError, type ApiRuntime } from "../verbs/types.ts"
import type { EnginePins } from "./add-engine-fields.ts"

export async function spawnSharedChild(
  daemon: DaemonRpc,
  parentTaskId: string,
  command: string | undefined,
  title?: string,
  pins: EnginePins = {},
): Promise<SerializedTask> {
  const vendor = command ? resolveCommandProtocol(command) : undefined
  const res = await daemon.request<{ task: SerializedTask }>("task.spawn", {
    parentTaskId,
    worktree: false,
    ...(title ? { title } : {}),
    ...(command ? { command } : {}),
    ...(vendor ? { vendor } : {}),
    ...pins,
    ...(await dispatcherEnvPayload(daemon)),
  })
  return res.task
}

const FIRST_CONVERSATION_LOCK_MS = 120_000

export function withFirstConversationLock<T>(taskId: string, fn: () => Promise<T>): Promise<T> {
  return withDeliveryLock(`${taskId}::new-conversation`, fn, { timeoutMs: FIRST_CONVERSATION_LOCK_MS })
}

export interface ConversationHome {
  readonly task: SerializedTask
  readonly child: boolean
}

async function engineStarted(daemon: DaemonRpc, runtime: ApiRuntime, task: SerializedTask): Promise<boolean> {
  if (task.ptyAlias) return true
  const tabs = (await readDaemonTabs(daemon, task.id))?.tabs ?? []
  const engines = tabs.filter((tab) => tab.kind === "engine")
  if (engines.length === 0) return false
  if (engines.some((tab) => tab.spawned)) return true
  const { tabs: rows } = await runtime.taskTabs(task.id, taskEngineArgv(task), await ptyScopeOf(daemon, task))
  return rows.find((row) => row.id === engines[0]?.id)?.alive === true
}

export async function ownConversation(
  daemon: DaemonRpc,
  runtime: ApiRuntime,
  task: SerializedTask,
  command: string | undefined,
  title: string,
): Promise<SerializedTask | null> {
  if (await engineStarted(daemon, runtime, task)) return null
  if (command && command !== task.command) {
    const vendor = resolveCommandProtocol(command)
    await daemon.request("task.setCommand", { taskId: task.id, command, ...(vendor ? { vendor } : {}) })
  }
  if (title && task.title === PLACEHOLDER_TASK_TITLE) {
    await daemon.request("task.rename", { taskId: task.id, title }).catch(() => undefined)
  }
  return (await daemon.request<{ task: SerializedTask }>("task.get", { taskId: task.id })).task
}

export async function conversationHome(
  daemon: DaemonRpc,
  runtime: ApiRuntime,
  task: SerializedTask,
  command: string | undefined,
  pins: EnginePins = {},
): Promise<ConversationHome> {
  const own = await ownConversation(daemon, runtime, task, command, "")
  if (!own) return { task: await spawnSharedChild(daemon, task.id, command, undefined, pins), child: true }
  if (pins.effort === undefined && pins.model === undefined) return { task: own, child: false }
  await daemon.request("task.setVendor", { taskId: own.id, vendor: own.vendor, ...pins })
  return { task: (await daemon.request<{ task: SerializedTask }>("task.get", { taskId: own.id })).task, child: false }
}

const ENGINE_REFUSALS: Record<string, true> = {
  ENGINE_LIMIT: true,
  ENGINE_ADMISSION_BUSY: true,
  ENGINE_ADMISSION_UNAVAILABLE: true,
}

export async function failSharedChild(
  daemon: DaemonRpc,
  err: unknown,
  childTaskId: string,
  retryArgs: readonly string[],
): Promise<never> {
  if (!(err instanceof ApiError)) throw err
  if (ENGINE_REFUSALS[err.code]) {
    await daemon.request("task.delete", { taskId: childTaskId }).catch(() => undefined)
    throw new ApiError(err.message, err.code, { ...err.data, nextCommandArgs: retryArgs })
  }
  throw new ApiError(err.message, err.code, { ...err.data, childTaskId })
}
