import { connectIfRunning } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import type { ConnectorHealthMap } from "./health.ts"

export async function readConnectorHealth(): Promise<ConnectorHealthMap | null> {
  const client = await connectIfRunning().catch(() => null)
  if (!client) return null
  try {
    return (await client.request<{ connectors?: ConnectorHealthMap }>("daemon.status")).connectors ?? null
  } catch {
    return null
  } finally {
    client.close()
  }
}
