import { hostname } from "node:os"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { RoveDaemonClient, RpcTimeoutError } from "@sma1lboy/rove-daemon/client/index.ts"
import {
  type ApiEnvelope,
  type ApiParams,
  type DaemonRequestName,
  INSIDE_WORKTREE,
} from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { tooOld } from "./failure.ts"

export const holdsTask =
  (client: { request(name: "task.get", payload: { taskId: string }): Promise<unknown> }) =>
  (taskId: string): Promise<boolean> =>
    client.request("task.get", { taskId }).then(
      () => true,
      (err) => !/task not found/i.test(errorMessage(err)),
    )

const STILL_THERE_MS = 15_000

export const farClient = (socketPath: string): RoveDaemonClient =>
  new RoveDaemonClient(socketPath, hostname() || "a hub")

export async function answers(socketPath: string): Promise<boolean> {
  const client = farClient(socketPath)
  try {
    await client.request("hello", { tasks: false })
    return true
  } catch {
    return false
  } finally {
    client.close()
  }
}

export async function requestWhileAlive<T>(
  client: Pick<RoveDaemonClient, "request">,
  name: DaemonRequestName,
  payload: unknown,
): Promise<T> {
  const gone = Promise.withResolvers<never>()
  const probe = () =>
    void client.request("hello", { tasks: false }).catch((err) => {
      if (err instanceof RpcTimeoutError) gone.reject(err)
    })
  const timer = setInterval(probe, STILL_THERE_MS)
  try {
    return await Promise.race([client.request<T>(name, payload), gone.promise])
  } finally {
    clearInterval(timer)
  }
}

export interface AskOptions {
  readonly once?: string
  readonly signal?: AbortSignal
  readonly progress?: (batch: unknown) => void | Promise<void>
}

export async function invokeThere(
  client: Pick<RoveDaemonClient, "request" | "on">,
  alias: string,
  verb: string,
  params: ApiParams,
  { once, signal, progress }: AskOptions = {},
): Promise<ApiEnvelope> {
  if (progress) client.on("api.progress", ({ payload }) => void (signal?.aborted || progress(payload)))
  const envelope = await requestWhileAlive<ApiEnvelope>(client, "api.invoke", {
    verb,
    params,
    forwarded: true,
    from: hostname(),
    ...(once ? { once } : {}),
    ...(progress ? { progress: true } : {}),
  })
  if (envelope.ok) return envelope
  const { code, message } = envelope.error
  if (code === "BAD_FLAG" && params[INSIDE_WORKTREE] !== undefined && message.includes(INSIDE_WORKTREE))
    return tooOld(alias)
  if (verb === "deliveries") {
    if (code === "MISSING_FLAG" && params["task-id"] === undefined) return tooOld(alias)
    if (code === "BAD_FLAG" && message.startsWith("unknown flag --since-days ")) return tooOld(alias)
  }
  return code === "UNKNOWN_VERB" || (code === "BAD_VERB" && verb !== "schema") ? tooOld(alias) : envelope
}
