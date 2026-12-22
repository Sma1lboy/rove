import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { knownUnreachable } from "@sma1lboy/rove-core/machines/reachability.ts"
import type { MachineConfig } from "@sma1lboy/rove-core/machines/registry.ts"
import { OFFLINE_RETRY_MAX_MS, startTunnel } from "@sma1lboy/rove-core/machines/tunnel.ts"
import { describe, expect, it } from "vitest"

const config: MachineConfig = { host: "narwhal", auth: { kind: "key" } }

const home = mkdtempSync(join(tmpdir(), "rove-tunnel-"))

const POSIX = process.platform !== "win32"

function harness(answers: { ensure: boolean[]; check: boolean[]; hangAfter?: number }) {
  const pending: Array<() => void> = []
  const delays: number[] = []
  const ensureCalls: number[] = []
  const handle = startTunnel({
    alias: "narwhal",
    config,
    remoteDaemonSocket: "/r/daemon.sock",
    remotePtySocket: "/r/pty.sock",
    home,
    ensureFn: async () => {
      ensureCalls.push(1)
      if (ensureCalls.length > (answers.hangAfter ?? Number.POSITIVE_INFINITY)) await new Promise(() => {})
      return answers.ensure.shift() ?? false
    },
    checkFn: async () => answers.check.shift() ?? true,
    setTimeoutFn: (fn, ms) => {
      pending.push(fn)
      delays.push(ms)
      return 0
    },
  })
  const tick = async (): Promise<void> => {
    const due = pending.splice(0, pending.length)
    for (const fn of due) fn()
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  }
  return { handle, tick, pending, ensureCalls, delays }
}

describe.skipIf(!POSIX)("startTunnel", () => {
  it("stays offline and keeps retrying while the machine is unreachable", async () => {
    const h = harness({ ensure: [false, false, true], check: [] })
    await h.tick()
    expect(h.handle.state()).toBe("offline")
    expect(h.pending.length).toBe(1)
    await h.tick()
    expect(h.handle.state()).toBe("offline")
    await h.tick()
    expect(h.handle.state()).toBe("online")
  })

  it("an unreachable machine backs off to one ssh attempt every 30 s, not every 5 s", async () => {
    const h = harness({ ensure: [], check: [] })
    await h.tick()
    let elapsed = 0
    while (elapsed < 10 * 60_000) {
      elapsed += h.delays.at(-1) ?? 0
      await h.tick()
    }
    expect(h.ensureCalls.length).toBeLessThanOrEqual(30)
    expect(h.delays.at(-1)).toBe(OFFLINE_RETRY_MAX_MS)
  })

  it("goes offline when a live forward stops answering, then re-establishes it", async () => {
    const h = harness({ ensure: [true, true], check: [false] })
    await h.tick()
    expect(h.handle.state()).toBe("online")
    await h.tick()
    expect(h.handle.state()).toBe("online")
    expect(h.ensureCalls.length).toBe(2)
  })

  it("tells other processes the machine is gone while it is still trying to get it back", async () => {
    const h = harness({ ensure: [true], check: [false], hangAfter: 1 })
    await h.tick()
    expect(knownUnreachable({ alias: "narwhal", ...config }, home)).toBe(false)
    await h.tick()
    expect(h.handle.state()).toBe("offline")
    expect(knownUnreachable({ alias: "narwhal", ...config }, home)).toBe(true)
  })

  it("stops trying once stopped", async () => {
    const h = harness({ ensure: [false], check: [] })
    await h.tick()
    h.handle.stop()
    const before = h.ensureCalls.length
    await h.tick()
    expect(h.ensureCalls.length).toBe(before)
  })
})
