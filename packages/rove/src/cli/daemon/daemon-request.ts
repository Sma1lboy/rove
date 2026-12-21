import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { defaultDaemonSocketPath } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"

export async function defaultDaemonRequest<T = unknown>(name: string, payload?: unknown): Promise<T> {
  const client = new RoveDaemonClient(defaultDaemonSocketPath())
  try {
    return await client.request<T>(name as never, payload)
  } finally {
    client.close()
  }
}
