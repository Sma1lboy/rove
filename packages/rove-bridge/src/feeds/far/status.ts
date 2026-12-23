import type { MachineFeed } from "@sma1lboy/rove-client/machines/feed.ts"
import { farClient } from "@sma1lboy/rove-core/machines/ask-machine.ts"
import { machineDaemonSocket, requireMachine } from "@sma1lboy/rove-core/machines/forward.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type { FarStatus } from "../row-status.ts"

export function farStatus(
  hub: Pick<MachineFeed, "liveSignal" | "machinesSignal">,
  machineOf: (taskId: string) => string | undefined,
): FarStatus {
  const clients = new Map<string, RoveDaemonClient>()
  return {
    machineOf,
    tabStatus: (taskId, tabId) => hub.liveSignal().get().status.get(taskId)?.tabs[tabId],
    async request(alias, name, payload) {
      const socketPath = await machineDaemonSocket(requireMachine(alias))
      if (!socketPath) return
      let client = clients.get(alias)
      if (client?.socketPath !== socketPath) {
        client?.close()
        client = farClient(socketPath)
        clients.set(alias, client)
      }
      await client.request(name, payload)
    },
    onOnline(listener) {
      let online = new Set<string>()
      return hub.machinesSignal().subscribe(() => {
        const now = new Set(
          hub
            .machinesSignal()
            .get()
            .filter((row) => row.state === "online")
            .map((row) => row.alias),
        )
        for (const alias of now) if (!online.has(alias)) listener(alias)
        online = now
      })
    },
  }
}
