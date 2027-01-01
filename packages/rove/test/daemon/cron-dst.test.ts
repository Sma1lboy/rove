const savedTz = process.env.TZ
process.env.TZ = "America/New_York"

import { sweepAutomations } from "@sma1lboy/rove-daemon/daemon/automations/automation-runner.ts"
import { latestCronAtOrBefore, nextCronAfter } from "@sma1lboy/rove-daemon/daemon/automations/cron.ts"
import { afterAll, afterEach, describe, expect, it, vi } from "vitest"
import { automation, fakeDeps, tempStore } from "./automation-runner-fixtures.ts"

afterAll(() => {
  if (savedTz === undefined) Reflect.deleteProperty(process.env, "TZ")
  else process.env.TZ = savedTz
})

function day(ms: number): string {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

function fireTimes(expression: string, fromIso: string, count: number): string[] {
  let t = new Date(fromIso).getTime()
  const out: string[] = []
  for (let i = 0; i < count; i++) {
    t = nextCronAfter(expression, t)
    out.push(day(t))
  }
  return out
}

describe("DST fall-back", () => {
  it("fires a daily routine once on the day the clock repeats an hour", () => {
    expect(fireTimes("0 1 * * *", "2025-11-01T12:00:00Z", 3)).toEqual([
      "2025-11-02 01:00",
      "2025-11-03 01:00",
      "2025-11-04 01:00",
    ])
  })

  it("missed-run compensation finds the run from the hour's first pass", () => {
    const found = latestCronAtOrBefore(
      "50 1 * * *",
      new Date("2025-11-02T06:10:00Z").getTime(),
      new Date(2025, 9, 1).getTime(),
    )
    expect(found).toBe(new Date("2025-11-02T05:50:00Z").getTime())
  })

  it("a one-time reminder set in the hour the clock repeats stays on that day", () => {
    const now = new Date("2025-11-02T06:20:00Z").getTime()
    const when = new Date("2025-11-02T06:30:00Z").getTime()
    expect(nextCronAfter("30 1 2 11 *", now)).toBe(when)
    expect(latestCronAtOrBefore("30 1 2 11 *", when + 5_000, now)).toBe(when)
  })
})

describe("a schedule for every hour when the clock repeats one", () => {
  const MIN = 60_000
  afterEach(() => {
    process.env.TZ = "America/New_York"
  })

  it.each([
    ["America/New_York", "*/10 * * * *", 10, "2026-11-01T04:55:00Z"],
    ["America/New_York", "5 * * * *", 60, "2026-11-01T04:55:00Z"],
    ["America/Santiago", "*/30 * * * *", 30, "2026-04-05T01:55:00Z"],
  ])("%s: %s keeps its distance, and the sweep finds each run", (zone, expression, minutes, from) => {
    process.env.TZ = zone
    const start = Date.parse(from)
    const runs = [nextCronAfter(expression, start)]
    while (runs.at(-1)! < start + 4 * 60 * MIN) runs.push(nextCronAfter(expression, runs.at(-1)!))
    expect(runs).toEqual(runs.map((_, i) => runs[0]! + i * minutes * MIN))
    for (const at of runs) {
      expect(latestCronAtOrBefore(expression, at + 40_000, start)).toBe(at)
      expect(latestCronAtOrBefore(expression, at + 40_000, at - MIN)).toBe(at)
    }
  })

  it("runs once per scheduled time through the repeated hour, and a fixed hour only once", async () => {
    let clock = Date.parse("2026-11-01T04:55:00Z")
    const store = await tempStore(() => clock)
    const { deps } = fakeDeps({ store })
    const createdAt = new Date(clock).toISOString()
    const often = await store.create(automation({ schedule: "*/30 * * * *", createdAt }))
    const fixed = await store.create(automation({ schedule: "30 1 * * *", createdAt }))
    for (; clock < Date.parse("2026-11-01T07:10:00Z"); clock += MIN)
      await sweepAutomations({ ...deps, now: () => clock })
    const times = (id: string) =>
      store
        .runsFor(id)
        .map((run) => run.scheduledFor.slice(11, 16))
        .reverse()
    expect(times(often.id)).toEqual(["05:00", "05:30", "06:00", "06:30", "07:00"])
    expect(times(fixed.id)).toEqual(["05:30"])
  })
})

describe("DST spring-forward", () => {
  it("still fires on the day the local time is skipped", () => {
    expect(fireTimes("30 2 * * *", "2025-03-08T12:00:00Z", 3)).toEqual([
      "2025-03-09 03:30",
      "2025-03-10 02:30",
      "2025-03-11 02:30",
    ])
  })

  it("missed-run compensation sees that day too", () => {
    const found = latestCronAtOrBefore(
      "30 2 * * *",
      new Date(2025, 2, 9, 18, 0).getTime(),
      new Date(2025, 2, 1).getTime(),
    )
    expect(found === null ? null : day(found)).toBe("2025-03-09 03:30")
  })
})

describe("scan cost", () => {
  it("a valid-but-never-matching expression is looked up day by day, not minute by minute", () => {
    let dates = 0
    const now = Date.now()
    vi.stubGlobal(
      "Date",
      class extends Date {
        constructor(...parts: [number]) {
          super(...parts)
          dates++
        }
      },
    )
    try {
      expect(() => nextCronAfter("0 0 30 2 *", now)).toThrow(/never matches/)
    } finally {
      vi.unstubAllGlobals()
    }
    expect(dates).toBeLessThan(10 * 366 * 4)
  })
})
