import { hostname } from "node:os"
import { RoveDaemonClient, RpcTimeoutError } from "@sma1lboy/rove-daemon/client/index.ts"
import {
  type ApiEnvelope,
  type ApiParams,
  type DaemonRequestName,
  INSIDE_WORKTREE,
} from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { tooOld } from "./failure.ts"

const STILL_THERE_MS = 15_000

export const farClient = (socketPath: string): RoveDaemonClient =>
  new RoveDaemonClient(socketPath, hostname() || "a hub")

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

export async function invokeThere(
  client: Pick<RoveDaemonClient, "request">,
  alias: string,
  verb: string,
  params: ApiParams,
  once?: string,
): Promise<ApiEnvelope> {
  const envelope = await requestWhileAlive<ApiEnvelope>(client, "api.invoke", {
    verb,
    params,
    forwarded: true,
    from: hostname(),
    ...(once ? { once } : {}),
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
