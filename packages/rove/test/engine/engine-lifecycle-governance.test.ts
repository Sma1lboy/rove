import { RestoreGate } from "@sma1lboy/rove-daemon/daemon/pty/pty-restore-gate.ts"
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
