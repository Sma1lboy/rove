import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { ensureDaemonReachable } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import type { DaemonRequestName } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { isDaemonUnreachable } from "./invoke-core.ts"

const REPEATABLE: ReadonlySet<DaemonRequestName> = new Set<DaemonRequestName>([
  "task.list",
  "task.get",
  "task.ensureWorktree",
  "task.setPrompt",
  "tabs.get",
])

const cutOff = (err: unknown): boolean => err instanceof Error && err.message === "daemon connection closed"

export function rideOverRestart<T extends Pick<DaemonRpc, "request">>(
  client: T,
  untilUp: () => Promise<unknown> = ensureDaemonReachable,
): T {
  const ask = client.request.bind(client)
  client.request = async <R>(name: DaemonRequestName, payload?: unknown): Promise<R> => {
    try {
      return await ask<R>(name, payload)
    } catch (err) {
      if (!isDaemonUnreachable(err) && !(cutOff(err) && REPEATABLE.has(name))) throw err
      await untilUp().catch(() => {
        throw err
      })
      return ask<R>(name, payload)
    }
  }
  return client
}
