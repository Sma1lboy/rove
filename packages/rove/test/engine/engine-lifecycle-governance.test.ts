import { RestoreGate } from "@sma1lboy/rove-daemon/daemon/pty/pty-restore-gate.ts"
import {
  type EvictGuards,
  type LiveEngine,
  pickIdleEvictions,
} from "@sma1lboy/rove-daemon/daemon/quota/engine-idle-evict.ts"
import { describe, expect, it } from "vitest"

function fakeClock() {
  let now = 0
  const timers: { at: number; fn: () => void }[] = []
  return {
    now: () => now,
    setTimer: (fn: () => void, ms: number) => {
      timers.push({ at: now + ms, fn })
    },
    advance(ms: number) {
      const end = now + ms
      for (;;) {
        timers.sort((a, b) => a.at - b.at)
        const next = timers[0]
        if (!next || next.at > end) break
        timers.shift()
        now = next.at
        next.fn()
      }
      now = end
    },
  }
}

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

describe("RestoreGate", () => {
  it("staggers a burst, caps concurrent starts, and lets a viewed session jump the queue", async () => {
    const clock = fakeClock()
    const gate = new RestoreGate({ maxStarting: 2, staggerMs: 100, holdMs: 1_000 }, clock)
    const granted: string[] = []
    for (const key of ["a", "b", "c", "d"]) void gate.admit(key, false).then(() => granted.push(key))
    void gate.admit("viewed", true).then(() => granted.push("viewed"))
    await flush()
    expect(granted).toEqual(["a"])

    clock.advance(100)
    await flush()
    expect(granted).toEqual(["a", "viewed"])

    clock.advance(500)
    await flush()
    expect(granted).toEqual(["a", "viewed"])

    clock.advance(400)
    await flush()
    expect(granted).toEqual(["a", "viewed", "b"])

    clock.advance(100)
    await flush()
    expect(granted).toEqual(["a", "viewed", "b", "c"])
  })

  it("admits everything at once when concurrency is 0", async () => {
    const gate = new RestoreGate({ maxStarting: 0, staggerMs: 100, holdMs: 1_000 }, fakeClock())
    await Promise.all(["a", "b", "c"].map((key) => gate.admit(key, false)))
  })
})

const MIN = 60_000
const engine = (key: string, quietMin: number, now: number): LiveEngine => ({
  key,
  taskId: key,
  tabId: "tab-1",
  vendor: "claude",
  generation: `g-${key}`,
  lastOutputAt: now - quietMin * MIN,
})
const safe: EvictGuards = {
  isIdle: () => true,
  hasPendingWork: () => false,
  isPinned: () => false,
  canResume: () => true,
}

describe("pickIdleEvictions", () => {
  const now = 1_000 * MIN
  const config = { limit: 2, cooldownMs: 30 * MIN }

  it("evicts only the excess, least recently active first", () => {
    const engines = [engine("new", 40, now), engine("oldest", 300, now), engine("old", 120, now), engine("x", 31, now)]
    expect(pickIdleEvictions(engines, safe, config, now).map((e) => e.key)).toEqual(["oldest", "old"])
  })

  it("does nothing at or under the cap", () => {
    expect(pickIdleEvictions([engine("a", 300, now), engine("b", 300, now)], safe, config, now)).toEqual([])
  })

  it.each<[string, Partial<EvictGuards> | null, number]>([
    ["still in its cooldown", null, 10],
    ["busy or waiting on permission", { isIdle: () => false }, 300],
    ["holding a delivery or routine", { hasPendingWork: () => true }, 300],
    ["pinned", { isPinned: () => true }, 300],
    ["not losslessly resumable", { canResume: () => false }, 300],
  ])("never picks an engine that is %s", (_label, override, quietMin) => {
    const engines = [engine("target", quietMin, now), engine("b", 1, now), engine("c", 1, now)]
    expect(pickIdleEvictions(engines, { ...safe, ...override }, config, now)).toEqual([])
  })
})
