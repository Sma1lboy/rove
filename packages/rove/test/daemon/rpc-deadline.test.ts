import { BLOCKING_RPCS } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { blockingRpcNames, createDaemonHandlerRegistry } from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
import { describe, expect, it } from "vitest"

describe("rpc deadline policy", () => {
  it("matches what the handler registry declares", () => {
    expect([...blockingRpcNames(createDaemonHandlerRegistry())].sort()).toEqual([...BLOCKING_RPCS].sort())
  })
})
