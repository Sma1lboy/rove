import type { DaemonRequestName } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import {
  DAEMON_PROTOCOL_VERSION,
  MIN_COMPATIBLE_PROTOCOL_VERSION,
} from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { type DaemonHarness, bootDaemonHarness, waitFor } from "./harness.ts"

describe("daemon socket adversarial paths", () => {
  let h: DaemonHarness

  beforeEach(async () => {
    h = await bootDaemonHarness()
  })

  afterEach(async () => {
    await h.close()
  })

  it("a malformed JSON line gets a parse-error response and the connection survives", async () => {
    const raw = await h.rawSocket()
    raw.sendLine("this is not json {{{")
    const parseError = await raw.nextFrame((f) => f.type === "response" && f.id === "parse-error")
    expect(parseError.error?.message).toBeTruthy()
    expect(parseError.error && "name" in parseError.error).toBe(false)

    raw.request("daemon.status", {}, "after-garbage")
    const ok = await raw.nextFrame((f) => f.type === "response" && f.id === "after-garbage")
    expect(ok.error).toBeUndefined()
    expect((ok.payload as { daemonPid: number }).daemonPid).toBe(process.pid)
  })

  it("a non-request frame from a client is refused with the request-only wire error", async () => {
    const raw = await h.rawSocket()
    raw.sendLine(JSON.stringify({ type: "event", name: "task.snapshot", payload: {} }))
    const refusal = await raw.nextFrame((f) => f.type === "response" && f.id === "parse-error")
    expect(refusal.error?.message).toBe("daemon only accepts request frames from clients")
  })

  it("an unknown request name rejects with the registry error and keeps the client usable", async () => {
    const client = h.client()
    await expect(client.request("definitely.not.a.thing" as DaemonRequestName)).rejects.toThrow(
      "unknown daemon request: definitely.not.a.thing",
    )
    const status = (await client.request("daemon.status")) as { daemonPid: number }
    expect(status.daemonPid).toBe(process.pid)
  })

  it("hello refuses an out-of-range protocol peer and accepts a compatible one", async () => {
    const client = h.client()
    const ancient = MIN_COMPATIBLE_PROTOCOL_VERSION - 1
    await expect(client.request("hello", { protocolVersion: ancient, minProtocolVersion: ancient })).rejects.toThrow(
      /Upgrade Rove/,
    )
    const future = DAEMON_PROTOCOL_VERSION + 50
    await expect(client.request("hello", { protocolVersion: future, minProtocolVersion: future })).rejects.toThrow(
      /Upgrade Rove/,
    )
    const hello = (await client.request("hello", {
      protocolVersion: DAEMON_PROTOCOL_VERSION,
      minProtocolVersion: MIN_COMPATIBLE_PROTOCOL_VERSION,
    })) as { protocolVersion: number; minProtocolVersion: number }
    expect(hello.protocolVersion).toBe(DAEMON_PROTOCOL_VERSION)
    expect(hello.minProtocolVersion).toBe(MIN_COMPATIBLE_PROTOCOL_VERSION)
  })

  it("a client that disconnects mid-request never takes the daemon down", async () => {
    const raw = await h.rawSocket()
    raw.request("hello", {})
    raw.destroy()

    const raw2 = await h.rawSocket()
    raw2.request("subscribe", {})
    raw2.destroy()

    const client = h.client()
    const status = (await client.request("daemon.status")) as { daemonPid: number }
    expect(status.daemonPid).toBe(process.pid)
  })

  it("a stalled subscriber never blocks delivery to a healthy one (backpressure end-to-end)", async () => {
    const stalled = await h.rawSocket()
    stalled.request("subscribe", {})
    await stalled.nextFrame((f) => f.type === "response")
    stalled.socket.pause()

    const seen: string[] = []
    const healthy = h.client()
    healthy.onChannel("engine-state", (payload) => seen.push(payload.taskId))
    await healthy.subscribe()

    const note = "x".repeat(8192)
    const reporter = h.client()
    for (let i = 0; i < 100; i++) {
      await reporter.request("engine.reportEvent", { taskId: `task-${i}`, kind: "turn-start", detail: { note } })
    }

    expect(await waitFor(() => seen.includes("task-99"), 5000)).toBe(true)
    expect(seen.length).toBe(100)
    const status = (await healthy.request("daemon.status")) as { daemonPid: number }
    expect(status.daemonPid).toBe(process.pid)
  })
})
