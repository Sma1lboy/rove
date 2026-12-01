import type { DaemonRequestName } from "../daemon/protocol.ts"

export interface DaemonRpcClient {
  request<T = unknown>(name: DaemonRequestName, payload?: unknown): Promise<T>
}
