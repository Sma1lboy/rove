import type { DaemonRequestName } from "../daemon/contracts/protocol.ts"

export interface DaemonRpcClient {
  request<T = unknown>(name: DaemonRequestName, payload?: unknown): Promise<T>
}
