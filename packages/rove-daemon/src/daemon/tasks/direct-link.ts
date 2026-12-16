import type { DaemonRpcClient } from "../../client/rpc.ts"
import type { DaemonRequestName } from "../contracts/protocol.ts"
import { type DaemonHandlerContext, createDaemonHandlerRegistry, dispatchDaemonRequest } from "../handlers/handlers.ts"

export function createDirectLink(args: {
  ctx: (clientId: number) => DaemonHandlerContext
}): DaemonRpcClient {
  const handlers = createDaemonHandlerRegistry()
  return {
    async request<T>(name: DaemonRequestName, payload?: unknown): Promise<T> {
      return (await dispatchDaemonRequest(handlers, name, payload, args.ctx(0))) as T
    },
  }
}
