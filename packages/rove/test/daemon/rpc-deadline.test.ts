import { BLOCKING_RPCS } from "@sma1lboy/rove-daemon/daemon/protocol"
import { blockingRpcNames, createDaemonHandlerRegistry } from "@sma1lboy/rove-daemon/daemon/server"
import { describe, expect, it } from "vitest"

describe("rpc deadline policy", () => {
  it("matches what the handler registry declares", () => {
    expect([...blockingRpcNames(createDaemonHandlerRegistry())].sort()).toEqual([...BLOCKING_RPCS].sort())
  })
})
