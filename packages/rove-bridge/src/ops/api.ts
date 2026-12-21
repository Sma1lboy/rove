import { ApiError, invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import {
  DAEMON_UNREACHABLE_MESSAGE,
  argvToParams,
  isDaemonUnreachable,
} from "@sma1lboy/rove-api/cli/api/runtime/invoke.ts"
import { withCursorImages } from "@sma1lboy/rove-core/engine/session/session-launch.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type {
  ApiEnvelope,
  ApiParams,
  DaemonRequestName,
  SerializedTask,
} from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { BridgeError } from "../transport/protocol.ts"
import type { BridgeApi } from "./types.ts"

function asBridgeError(err: unknown, fallback: string): BridgeError {
  const code = err && typeof err === "object" && "code" in err ? err.code : undefined
  const named = err instanceof Error && /^[A-Z][A-Z0-9_]+$/.test(err.name) ? err.name : fallback
  const data = err instanceof ApiError ? err.data : undefined
  return new BridgeError(
    typeof code === "string" ? code : named,
    err instanceof Error ? err.message : String(err),
    data,
  )
}

const DAEMON_WAIT_MS = 10_000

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

interface RemoteVerbs {
  machineOf(taskId: string): string | undefined
  forward(alias: string, verb: string, params: ApiParams): Promise<ApiEnvelope>
  localTasks?: () => readonly SerializedTask[]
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
  return {
    machineOf: (taskId) => remote?.machineOf(taskId),
    ...(localTask ? { localTask } : {}),
    ...(localTasks ? { localTasks } : {}),
    async verb<T>(name: string, argv: readonly string[], machine?: string, once?: string): Promise<T> {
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
          envelope = await remote.forward(alias, name, argvToParams(name, argv))
        } catch (err) {
          throw asBridgeError(err, "RPC_ERROR")
        }
        if (envelope.ok) return envelope.result as T
        const { code, message, ...data } = envelope.error
        throw new BridgeError(code, message, data)
      }
      if (once !== undefined) {
        const params = argvToParams(name, argv)
        const envelope = await acrossDaemonRestart(
          () => client.request<ApiEnvelope>("api.invoke", { verb: name, params, once, cursorImages: true }),
          daemonWaitMs,
        ).catch((err) => {
          throw asBridgeError(err, "RPC_ERROR")
        })
        if (envelope.ok) return envelope.result as T
        const { code, message, ...data } = envelope.error
        throw new BridgeError(code, message, data)
      }
      try {
        return (await withCursorImages(() => invokeVerb(name, argv, { client }))) as T
      } catch (err) {
        throw asBridgeError(err, "RPC_ERROR")
      }
    },
    async rpc<T>(name: DaemonRequestName, payload?: unknown): Promise<T> {
      try {
        return await acrossDaemonRestart(() => client.request<T>(name, payload), daemonWaitMs)
      } catch (err) {
        throw asBridgeError(err, "RPC_ERROR")
      }
    },
  }
}
