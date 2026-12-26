import { ApiError, invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import {
  DAEMON_UNREACHABLE_MESSAGE,
  argvToParams,
  isDaemonUnreachable,
} from "@sma1lboy/rove-api/cli/api/runtime/invoke.ts"
import { REMOTE_CALLER } from "@sma1lboy/rove-api/cli/api/verbs/types.ts"
import { withCursorImages } from "@sma1lboy/rove-core/engine/session/session-launch.ts"
import { unseen } from "@sma1lboy/rove-core/machines/failure.ts"
import type { MachineEntry } from "@sma1lboy/rove-core/machines/registry.ts"
import { RPC_HOME } from "@sma1lboy/rove-core/machines/rpc-home.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type {
  ApiEnvelope,
  ApiParams,
  DaemonRequestName,
  SerializedTask,
} from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { BridgeError } from "../transport/protocol.ts"
import type { BridgeApi, CodeHome } from "./types.ts"

function asBridgeError(err: unknown, fallback: string): BridgeError {
  if (err instanceof BridgeError) return err
  const raw = err && typeof err === "object" ? (err as { code?: unknown; data?: unknown }) : null
  const dataCode =
    raw?.data && typeof raw.data === "object" && "code" in raw.data ? (raw.data as { code?: unknown }).code : undefined
  const code = typeof raw?.code === "string" ? raw.code : typeof dataCode === "string" ? dataCode : undefined
  const named = err instanceof Error && /^[A-Z][A-Z0-9_]+$/.test(err.name) ? err.name : fallback
  const data = err instanceof ApiError ? err.data : undefined
  return new BridgeError(code ?? named, err instanceof Error ? err.message : String(err), data)
}

const DAEMON_WAIT_MS = 10_000

const hungUp = (err: unknown): boolean => err instanceof Error && err.message === "daemon connection closed"

const unconfirmed = (why: string): BridgeError =>
  new BridgeError("UNCONFIRMED", `${why}, so this message may or may not have arrived`)

async function acrossDaemonRestart<T>(run: () => Promise<T>, waitMs: number): Promise<T> {
  const deadline = Date.now() + waitMs
  for (;;) {
    try {
      return await run()
    } catch (err) {
      if (!isDaemonUnreachable(err)) throw err
      if (Date.now() >= deadline) throw new BridgeError("DAEMON_UNREACHABLE", DAEMON_UNREACHABLE_MESSAGE)
      await new Promise((resolve) => setTimeout(resolve, 300))
    }
  }
}

const ASKS_MACHINES_ITSELF: ReadonlySet<string> = new Set(["search"])

interface RemoteVerbs {
  machineOf(taskId: string): string | undefined
  forward(
    alias: string,
    verb: string,
    params: ApiParams,
    opts: { once?: string; signal?: AbortSignal; progress?: (batch: unknown) => void },
  ): Promise<ApiEnvelope>
  request?(alias: string, name: DaemonRequestName, payload: Record<string, unknown>): Promise<unknown>
  localTasks?: () => readonly SerializedTask[]
  anyMachine?: () => boolean
  unheard?: () => readonly MachineEntry[]
  codeOf?(taskId: string): CodeHome | undefined
}

export async function sessionHome(api: BridgeApi, taskId: string): Promise<string | undefined> {
  const alias = api.machineOf?.(taskId)
  if (alias === undefined && !api.localTask?.(taskId)) await api.rpc("task.get", { taskId })
  return alias
}

function taskIdOf(argv: readonly string[]): string | undefined {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === "--task-id") return argv[i + 1]
    if (arg?.startsWith("--task-id=")) return arg.slice("--task-id=".length)
  }
  return undefined
}

export function createBridgeApi(
  client: RoveDaemonClient,
  remote?: RemoteVerbs,
  daemonWaitMs = DAEMON_WAIT_MS,
): BridgeApi {
  let cachedList: readonly SerializedTask[] | null = null
  let cachedMap = new Map<string, SerializedTask>()
  const localTasks = remote?.localTasks
  const localTask = localTasks
    ? (taskId: string): SerializedTask | undefined => {
        const list = localTasks()
        if (list !== cachedList) {
          cachedList = list
          cachedMap = new Map(list.map((t) => [t.id, t]))
        }
        return cachedMap.get(taskId)
      }
    : undefined
  const homeOf = async (name: DaemonRequestName, payload: unknown): Promise<string | undefined> => {
    const id = payload && typeof payload === "object" && "taskId" in payload ? payload.taskId : undefined
    const taskId = typeof id === "string" ? id : undefined
    const alias = taskId === undefined ? undefined : remote?.machineOf(taskId)
    if (RPC_HOME[name] !== "session" && RPC_HOME[name] !== "code") {
      if (alias === undefined) return undefined
      throw new BridgeError("MACHINE_UNSUPPORTED", `"${name}" only works for a session on this computer`, {
        machine: alias,
      })
    }
    if (taskId === undefined) throw new BridgeError("BAD_ARGS", `"${name}" needs the session it is about`)
    if (alias !== undefined || name === "task.get" || !localTask || localTask(taskId)) return alias
    await acrossDaemonRestart(() => client.request("task.get", { taskId }), daemonWaitMs)
    return undefined
  }
  const refusal = async (err: unknown, taskId: unknown): Promise<BridgeError> => {
    const said = asBridgeError(err, "RPC_ERROR")
    if (typeof taskId !== "string" || !/task not found/i.test(said.message)) return said
    if (localTask?.(taskId) || remote?.machineOf(taskId) !== undefined) return said
    return asBridgeError((await unseen(remote?.unheard?.() ?? [], taskId)) ?? said, "RPC_ERROR")
  }
  const codeOf = (payload: unknown): CodeHome | undefined => {
    const id = payload && typeof payload === "object" && "taskId" in payload ? payload.taskId : undefined
    return typeof id === "string" ? remote?.codeOf?.(id) : undefined
  }
  return {
    codeOf: (taskId) => remote?.codeOf?.(taskId),
    machineOf: (taskId) => remote?.machineOf(taskId),
    anyMachine: () => remote !== undefined && remote.anyMachine?.() !== false,
    ...(localTask ? { localTask } : {}),
    ...(localTasks ? { localTasks } : {}),
    async verb<T>(
      name: string,
      argv: readonly string[],
      machine?: string,
      once?: string,
      signal?: AbortSignal,
      progress?: (batch: unknown) => void,
    ): Promise<T> {
      if (machine !== undefined && machine !== "local" && !remote) {
        throw new BridgeError("UNKNOWN_MACHINE", `this bridge serves no machine named "${machine}"`)
      }
      const taskId = taskIdOf(argv)
      const alias =
        machine !== undefined && machine !== "local"
          ? machine
          : taskId === undefined
            ? undefined
            : remote?.machineOf(taskId)
      if (alias !== undefined && remote) {
        let envelope: ApiEnvelope
        try {
          envelope = await remote.forward(alias, name, argvToParams(name, argv), { once, signal, progress })
        } catch (err) {
          throw asBridgeError(err, "RPC_ERROR")
        }
        if (envelope.ok) return envelope.result as T
        const { code, message, ...data } = envelope.error
        if (once !== undefined && code === "MACHINE_NO_ANSWER") throw unconfirmed(`the link to "${alias}" dropped`)
        throw new BridgeError(code, message, { ...data, machine: alias })
      }
      if (once !== undefined) {
        const params = argvToParams(name, argv)
        let cut = false
        const invoke = () =>
          client
            .request<ApiEnvelope>("api.invoke", {
              verb: name,
              params,
              once,
              cursorImages: true,
              ...(cut ? { again: true } : {}),
            })
            .catch((err) => {
              if (!hungUp(err)) throw err
              cut = true
              throw new BridgeError("DAEMON_UNREACHABLE", DAEMON_UNREACHABLE_MESSAGE)
            })
        const envelope = await acrossDaemonRestart(invoke, daemonWaitMs).catch((err) => {
          throw cut && isDaemonUnreachable(err) ? unconfirmed("Rove's daemon stopped") : asBridgeError(err, "RPC_ERROR")
        })
        if (envelope.ok) return envelope.result as T
        const { code, message, ...data } = envelope.error
        throw new BridgeError(code, message, data)
      }
      try {
        return (await withCursorImages(() =>
          invokeVerb(name, argv, {
            client,
            signal,
            progress,
            ...(ASKS_MACHINES_ITSELF.has(name) ? { caller: REMOTE_CALLER } : {}),
          }),
        )) as T
      } catch (err) {
        throw await refusal(err, taskId)
      }
    },
    async rpc<T>(name: DaemonRequestName, payload?: unknown, machine?: string): Promise<T> {
      try {
        const code = machine === undefined && RPC_HOME[name] === "code" ? codeOf(payload) : undefined
        const alias = code?.machine ?? machine ?? (await homeOf(name, payload))
        if (alias !== undefined) {
          if (!remote?.request)
            throw new BridgeError("UNKNOWN_MACHINE", `this bridge serves no machine named "${alias}"`)
          return (await remote.request(alias, name, {
            ...(payload as Record<string, unknown> | undefined),
            ...(code ? { taskId: code.taskId } : {}),
          })) as T
        }
        return await acrossDaemonRestart(() => client.request<T>(name, payload), daemonWaitMs)
      } catch (err) {
        throw await refusal(err, (payload as { taskId?: unknown } | undefined)?.taskId)
      }
    },
  }
}
