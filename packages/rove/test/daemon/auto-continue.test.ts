import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type TurnInterruption, attentionInboxItemKey } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { AttentionInboxStore } from "@sma1lboy/rove-daemon/daemon/stores/attention-inbox.ts"
import { AutoContinue } from "@sma1lboy/rove-daemon/daemon/tasks/auto-continue.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

const MIN = 60_000

describe("a turn that was cut off goes on by itself", () => {
  let dir: string
  let now: number
  let on: boolean
  let inbox: AttentionInboxStore
  let auto: AutoContinue
  let resumed: string[]
  let atOnce: number
  let peak: number
  let fails: Set<string>

  const make = () =>
    new AutoContinue({
      path: join(dir, "auto-continue.json"),
      enabled: () => on,
      items: () => inbox.snapshot(),
      hold: (key, at) => inbox.update(key, at, "hold"),
      now: () => now,
      timer: () => ({}),
      cancel: () => {},
      resume: async (taskId, tabId) => {
        atOnce += 1
        peak = Math.max(peak, atOnce)
        try {
          const key = attentionInboxItemKey({ taskId, tabId })
          const item = inbox.snapshot().find((row) => attentionInboxItemKey(row) === key)
          if (!item || !(await inbox.update(key, item.at, "resume"))) return false
          if (fails.has(taskId)) {
            await inbox.update(key, item.at, "resumeFailed", undefined, "the engine is not installed")
            return false
          }
          resumed.push(taskId)
          await inbox.update(key, item.at, "handle")
          return true
        } finally {
          atOnce -= 1
        }
      },
    })

  const cut = async (taskId: string, over: Partial<TurnInterruption> = {}) => {
    const base: TurnInterruption = { reason: "engine_exit", startedAt: now - MIN, stoppedAt: now, ...over }
    await inbox.recordInterrupted(
      taskId,
      "tab-1",
      auto.plan(taskId, "tab-1", base, inbox.heldState(taskId, "tab-1")),
      now,
    )
  }
  const left = (taskId: string) => inbox.snapshot().find((row) => row.taskId === taskId)
  const later = async (ms: number) => {
    now += ms
    await auto.run()
  }

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "rove-auto-continue-"))
    now = 1_000_000
    on = true
    resumed = []
    fails = new Set()
    atOnce = peak = 0
    inbox = new AttentionInboxStore(join(dir, "inbox.json"), new DaemonEventBus(), () => now)
    await inbox.init()
    auto = make()
    inbox.setRestoresQuiet(() => auto.enabled())
    await auto.init()
  })
  afterEach(async () => await rm(dir, { recursive: true, force: true }))

  it("waits ten seconds, then continues three at a time, the one on screen first and then the latest to work", async () => {
    auto.watch((taskId) => taskId === "t2")
    for (const [i, id] of ["t1", "t2", "t3", "t4", "t5"].entries()) await cut(id, { stoppedAt: now - i })
    await later(9_000)
    expect(resumed).toEqual([])
    await later(1_000)
    expect(resumed).toEqual(["t2", "t1", "t3", "t4", "t5"])
    expect(peak).toBe(3)
    expect(inbox.snapshot()).toEqual([])
  })

  it("starts a session that comes due while others are being continued, without waiting for them", async () => {
    await cut("t1")
    now += 1
    await cut("t2")
    await cut("t3")
    now += 9_999
    const first = auto.run()
    now += 1
    await Promise.all([first, auto.run()])
    expect(resumed).toHaveLength(3)
    expect(peak).toBe(3)
  })

  it("leaves a session that was waiting for an answer with the other decisions, and one out of quota alone", async () => {
    const died = (taskId: string) =>
      inbox.recordEngineDeath(taskId, "tab-1", { exit: { code: 143, signal: null } }, now)
    for (const taskId of ["t1", "t2"]) await inbox.record(taskId, "awaiting-input", undefined, "tab-1", now)
    await inbox.record("t3", "turn-failed", { failure: "rate_limit" }, "tab-1", now)
    await died("t1")
    for (const taskId of ["t1", "t2", "t3"]) await cut(taskId)
    await died("t2")
    await died("t3")
    await later(MIN)
    expect(resumed).toEqual([])
    for (const taskId of ["t1", "t2"])
      expect(left(taskId)).toMatchObject({ state: "permission_needed", detail: { interrupted: { stays: "asking" } } })
    expect(left("t3")?.detail?.interrupted).toEqual({ reason: "engine_exit", startedAt: 940_000, stoppedAt: 1_000_000 })
  })

  it("does not continue a session that is cut off again within ten minutes of being continued", async () => {
    await cut("t1")
    await later(10_000)
    now += 5 * MIN
    await cut("t1")
    await later(MIN)
    expect(resumed).toEqual(["t1"])
    expect(left("t1")?.detail?.interrupted).toMatchObject({ stays: "again" })
    now += 10 * MIN
    await inbox.update(attentionInboxItemKey({ taskId: "t1", tabId: "tab-1" }), left("t1")?.at ?? 0, "handle")
    await cut("t1")
    await later(10_000)
    expect(resumed).toEqual(["t1", "t1"])
  })

  it("continues a session again when the turn it continued has finished before the next cut", async () => {
    await cut("t1")
    await later(10_000)
    auto.finished("t1", "tab-1")
    now += 2 * MIN
    await cut("t1")
    await later(10_000)
    expect(resumed).toEqual(["t1", "t1"])
  })

  it("stops at the third outage within half an hour, also after the daemon itself restarted", async () => {
    await cut("t1", { reason: "restart" })
    await later(10_000)
    now += 5 * MIN
    await cut("t1", { reason: "restart" })
    now += 11 * MIN
    auto = make()
    await auto.init()
    await cut("t2", { reason: "restart" })
    await later(MIN)
    expect(resumed).toEqual(["t1"])
    expect(left("t1")?.detail?.interrupted).toMatchObject({ stays: "again" })
    expect(left("t2")?.detail?.interrupted).toMatchObject({ stays: "storm" })
    expect(left("t2")?.detail?.interrupted?.autoAt).toBeUndefined()
    now += 31 * MIN
    await cut("t3", { reason: "restart" })
    await later(10_000)
    expect(resumed).toEqual(["t1", "t3"])
  })

  it("does nothing when switched off, also when that happens during the wait", async () => {
    await cut("t1")
    on = false
    await cut("t2")
    await later(MIN)
    expect(resumed).toEqual([])
    expect(left("t1")?.detail?.interrupted).toEqual({ reason: "engine_exit", startedAt: 940_000, stoppedAt: 1_000_000 })
    expect(left("t2")?.detail?.interrupted?.autoAt).toBeUndefined()
  })

  it("keeps a session that was resting out of the Inbox after a restart, and lists it again when switched off", async () => {
    await inbox.recordRestored([{ taskId: "t1", tabId: "tab-1", generation: "g1" }])
    expect(left("t1")).toBeUndefined()
    on = false
    await inbox.recordRestored([{ taskId: "t2", tabId: "tab-1", generation: "g2" }])
    expect(left("t2")?.state).toBe("restored")
  })

  it("leaves a session alone once the person said not yet, and tries a failed one only once", async () => {
    fails.add("t2")
    await cut("t1")
    await cut("t2")
    await inbox.update(attentionInboxItemKey({ taskId: "t1", tabId: "tab-1" }), now, "hold")
    await later(10_000)
    await later(MIN)
    expect(resumed).toEqual([])
    expect(left("t1")?.detail?.interrupted?.autoAt).toBeUndefined()
    expect(left("t2")?.detail?.interrupted).toMatchObject({ error: "the engine is not installed" })
    expect(left("t2")?.detail?.interrupted?.autoAt).toBeUndefined()
  })
})
