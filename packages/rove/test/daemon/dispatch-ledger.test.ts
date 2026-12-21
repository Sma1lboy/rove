import { mkdtempSync, readdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { DispatchLedger, type DispatchSnapshot } from "@sma1lboy/rove-daemon/daemon/stores/dispatch-ledger.ts"
import { afterEach, describe, expect, it, vi } from "vitest"

function setup(now = 1_000) {
  const bus = new DaemonEventBus()
  const clock = { now }
  const ledger = new DispatchLedger(bus, () => clock.now)
  const engine = (taskId: string, tabId: string, state: string, at: number) =>
    bus.publish("engine-state", { taskId, tabId, state, at } as never)
  const published = () => bus.snapshot().find((e) => e.channel === "dispatch.snapshot")?.payload as DispatchSnapshot
  return { ledger, engine, published }
}

const send = { kind: "send" as const, from: { taskId: "main", tabId: "tab-1" }, promptHead: "fix the build" }

describe("dispatch ledger", () => {
  it("walks delivered → working → asking → working → done on the target tab, and publishes each step", () => {
    const { ledger, engine, published } = setup()
    ledger.record({ ...send, to: { taskId: "w", tabId: "tab-1" }, delivered: true })
    engine("w", "tab-1", "turn_complete", 1_001)
    expect(published().rows[0]?.status).toBe("delivered")
    engine("w", "tab-2", "running", 1_002)
    expect(published().rows[0]?.status).toBe("delivered")
    const steps = (
      [
        ["running", 1_003],
        ["permission_needed", 1_004],
        ["running", 1_005],
        ["turn_complete", 1_006],
        ["running", 1_007],
      ] as const
    ).map(([state, at]) => {
      engine("w", "tab-1", state, at)
      return published().rows[0]?.status ?? ""
    })
    expect(steps).toEqual(["working", "asking", "working", "done", "done"])
  })

  it("a send with no known tab takes the first tab its task reports from", () => {
    const { ledger, engine, published } = setup()
    ledger.record({ ...send, to: { taskId: "w", tabId: null }, delivered: true })
    engine("w", "tab-3", "running", 1_001)
    expect(published().rows[0]).toMatchObject({ status: "working", to: { taskId: "w", tabId: "tab-3" } })
  })

  it("a paste that did not land is failed at once; a dead engine fails an in-flight one", () => {
    const { ledger, engine, published } = setup()
    ledger.record({ ...send, to: { taskId: "a", tabId: "tab-1" }, delivered: false, reason: "no-session" })
    ledger.record({ ...send, to: { taskId: "b", tabId: "tab-1" }, delivered: true })
    engine("b", "tab-1", "dead", 1_001)
    expect(published().rows.map((r) => [r.status, r.reason])).toEqual([
      ["failed", "no-session"],
      ["failed", "dead"],
    ])
  })

  it("a send to another machine's task moves on the hub's relayed readings of it", () => {
    const bus = new DaemonEventBus()
    const ledger = new DispatchLedger(bus, () => 1_000)
    const relay = (activity: Record<string, { state: string; at: number }>) =>
      bus.publish("machines", { machines: [], tasks: [], live: { activity } } as never)
    ledger.record({ ...send, to: { taskId: "far", tabId: "tab-1" }, delivered: true })
    relay({ far: { state: "turn_complete", at: 999 } })
    expect(ledger.list().rows[0]?.status).toBe("delivered")
    relay({ far: { state: "running", at: 1_001 } })
    expect(ledger.list().rows[0]?.status).toBe("working")
    relay({})
    expect(ledger.list().rows[0]?.status).toBe("done")
  })

  it("an in-flight row outlives a daemon restart and still follows its worker to done", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "rove-dispatches-")), "dispatches.json")
    const before = new DispatchLedger(new DaemonEventBus(), () => 1_000, path)
    before.record({ ...send, to: { taskId: "w", tabId: "tab-1" }, delivered: true })
    await before.close()

    const bus = new DaemonEventBus()
    const after = new DispatchLedger(bus, () => 2_000, path)
    expect(after.list().rows.map((r) => [r.id, r.status])).toEqual([["x-1", "delivered"]])
    bus.publish("engine-state", { taskId: "w", tabId: "tab-1", state: "running", at: 2_000 } as never)
    bus.publish("engine-state", { taskId: "w", tabId: "tab-1", state: "turn_complete", at: 2_001 } as never)
    const later = after.record({ ...send, to: { taskId: "v", tabId: "tab-1" }, delivered: true })
    expect(after.list().rows.map((r) => [r.id, r.status])).toEqual([
      ["x-1", "done"],
      [later.id, "delivered"],
    ])
    expect(later.id).not.toBe("x-1")
    expect(after.list().rev).toBeGreaterThan(before.list().rev)
    await after.close()
  })

  it("a ledger file that cannot be parsed is kept beside the new one", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-dispatches-corrupt-"))
    const path = join(dir, "dispatches.json")
    writeFileSync(path, '{"rows":[')
    const ledger = new DispatchLedger(new DaemonEventBus(), () => 1_000, path)
    expect(ledger.list().rows).toEqual([])
    await ledger.close()
    expect(readdirSync(dir).filter((name) => name.startsWith("dispatches.json.corrupt-"))).toHaveLength(1)
  })

  describe("an in-flight row nothing moves", () => {
    afterEach(() => {
      vi.useRealTimers()
    })

    it("leaves the published snapshot after six hours even when nothing else changes", () => {
      vi.useFakeTimers({ now: 1_000 })
      const bus = new DaemonEventBus()
      const ledger = new DispatchLedger(bus)
      const published = () => bus.snapshot().find((e) => e.channel === "dispatch.snapshot")?.payload as DispatchSnapshot
      ledger.record({ ...send, to: { taskId: "w", tabId: "tab-1" }, delivered: true })
      ledger.record({ ...send, to: { taskId: "x", tabId: "tab-1" }, delivered: false, reason: "no-session" })

      vi.advanceTimersByTime(6 * 60 * 60_000 - 1)
      expect(published().rows.map((r) => r.status)).toEqual(["delivered", "failed"])
      vi.advanceTimersByTime(1)
      expect(published().rows.map((r) => r.status)).toEqual(["failed"])
      expect(ledger.list().rows).toEqual(published().rows)
      ledger.close()
    })
  })
})
