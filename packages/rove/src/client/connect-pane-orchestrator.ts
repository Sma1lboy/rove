import { RemoteOrchestrator, type RemoteOrchestratorOptions } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { logClient, logClientError } from "@sma1lboy/rove-daemon/client/client-log.ts"
import { connectIfRunning } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type { ChannelName } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"

export interface ConnectPaneOrchestratorOptions {
  readonly logTag?: string
  readonly channels?: readonly ChannelName[]
  readonly connect?: () => Promise<RoveDaemonClient | null>
  readonly orchestratorOptions?: Omit<RemoteOrchestratorOptions, "channels">
}

export async function connectPaneOrchestrator(
  options: ConnectPaneOrchestratorOptions = {},
): Promise<RemoteOrchestrator | null> {
  const tag = options.logTag ?? "orch-connect"
  const connect = options.connect ?? connectIfRunning
  let remote: RemoteOrchestrator | null = null
  try {
    const client = await connect()
    if (!client) {
      logClient(tag, "no daemon running — caller degrades")
      return null
    }
    remote = new RemoteOrchestrator(client, {
      ...options.orchestratorOptions,
      channels: options.channels,
    })
    await remote.init()
    return remote
  } catch (err) {
    logClientError(tag, err)
    remote?.dispose()
    return null
  }
}
