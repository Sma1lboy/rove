import { describe, expect, it } from "vitest"
import { modContext, modEvent } from "../src/context.ts"

const BASE = {
  ROVE_MOD_ID: "you.example",
  ROVE_MOD_ROOT: "/mods/you.example/checkout",
  ROVE_MOD_CONFIG_DIR: "/mods/you.example/config",
  ROVE_MOD_STATE_DIR: "/mods/you.example/state",
  ROVE_BIN_PATH: "/usr/local/bin/rove",
  ROVE_SOCKET_PATH: "/tmp/rove.sock",
}

describe("modContext", () => {
  it("parses the injected env", () => {
    const ctx = modContext({ ...BASE, ROVE_MOD_EVENT: "startup" })
    expect(ctx.modId).toBe("you.example")
    expect(ctx.binPath).toBe("/usr/local/bin/rove")
    expect(ctx.event).toBe("startup")
    expect(ctx.homeDir).toBeUndefined()
  })

  it("throws off-host with the missing key named", () => {
    expect(() => modContext({})).toThrow(/ROVE_MOD_ID/)
  })
})

describe("modEvent", () => {
  it("parses the envelope and is null outside event entrypoints", () => {
    expect(modEvent(BASE)).toBeNull()
    const envelope = modEvent({
      ...BASE,
      ROVE_MOD_EVENT_JSON: JSON.stringify({ event: "agent.idle", taskId: "t1", at: 123 }),
    })
    expect(envelope?.event).toBe("agent.idle")
    expect(envelope?.taskId).toBe("t1")
  })
})
