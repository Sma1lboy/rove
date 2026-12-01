import type { MachineConfig } from "@sma1lboy/rove-core/machines/registry.ts"
import { startTunnel } from "@sma1lboy/rove-core/machines/tunnel.ts"
import { describe, expect, it } from "vitest"

const config: MachineConfig = { host: "narwhal", auth: { kind: "key" } }

const POSIX = process.platform !== "win32"

function harness(answers: { ensure: boolean[]; check: boolean[] }) {
  const pending: Array<() => void> = []
  const ensureCalls: number[] = []
  const handle = startTunnel({
    alias: "narwhal",
    config,
    remoteDaemonSocket: "/r/daemon.sock",
    remotePtySocket: "/r/pty.sock",
    home: "/tmp/rove-tunnel-test",
    ensureFn: async () => {
      ensureCalls.push(1)
      return answers.ensure.shift() ?? false
    },
    checkFn: async () => answers.check.shift() ?? true,
    setTimeoutFn: (fn) => {
      pending.push(fn)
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
  return { handle, tick, pending, ensureCalls }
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

  it("goes offline when a live forward stops answering, then re-establishes it", async () => {
    const h = harness({ ensure: [true, true], check: [false] })
    await h.tick()
    expect(h.handle.state()).toBe("online")
    await h.tick()
    expect(h.handle.state()).toBe("online")
    expect(h.ensureCalls.length).toBe(2)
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
