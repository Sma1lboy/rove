import {
  cronMatches,
  cronProblem,
  isValidCron,
  latestCronAtOrBefore,
  nextCronAfter,
  nextCronRuns,
  parseCron,
} from "@sma1lboy/rove-daemon/daemon/automations/cron.ts"
import { describe, expect, it } from "vitest"

function at(y: number, mo: number, d: number, h = 0, mi = 0): number {
  return new Date(y, mo - 1, d, h, mi, 0, 0).getTime()
}

function iso(ms: number): string {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

describe("parseCron", () => {
  it("rejects anything but five fields", () => {
    expect(() => parseCron("* * * *")).toThrow(/5 fields/)
    expect(() => parseCron("* * * * * *")).toThrow(/5 fields/)
    expect(() => parseCron("")).toThrow(/5 fields/)
  })

  it("rejects out-of-range and malformed tokens", () => {
    expect(() => parseCron("60 * * * *")).toThrow(/out of range/)
    expect(() => parseCron("* 24 * * *")).toThrow(/out of range/)
    expect(() => parseCron("* * 0 * *")).toThrow(/out of range/)
    expect(() => parseCron("* * * 13 *")).toThrow(/out of range/)
    expect(() => parseCron("30-10 * * * *")).toThrow(/out of range/)
    expect(() => parseCron("abc * * * *")).toThrow(/invalid cron minute/)
    expect(() => parseCron("*/0 * * * *")).toThrow(/step/)
  })

  it("accepts names, ranges, lists, and steps", () => {
    expect(isValidCron("0 9 * * MON-FRI")).toBe(true)
    expect(isValidCron("*/15 * * * *")).toBe(true)
    expect(isValidCron("0 0 1 JAN,JUL *")).toBe(true)
    expect(isValidCron("30 9-17/4 * * *")).toBe(true)
  })

  it("treats weekday 7 and 0 as the same Sunday", () => {
    const zero = parseCron("0 0 * * 0")
    const seven = parseCron("0 0 * * 7")
    expect(cronMatches(zero, at(2026, 8, 2))).toBe(true)
    expect(cronMatches(seven, at(2026, 8, 2))).toBe(true)
  })

  it("expands a bare N/step from N to the field max", () => {
    const rule = parseCron("5/20 * * * *")
    expect([...rule.minutes].sort((a, b) => a - b)).toEqual([5, 25, 45])
  })
})

describe("cronMatches day-field OR rule", () => {
  const rule = parseCron("0 0 1 * MON")

  it("matches either day field and rejects a day that satisfies neither", () => {
    expect(cronMatches(rule, at(2026, 9, 1))).toBe(true)
    expect(cronMatches(rule, at(2026, 9, 7))).toBe(true)
    expect(cronMatches(rule, at(2026, 9, 2))).toBe(false)
  })

  it("ANDs nothing when only one day field is restricted", () => {
    const domOnly = parseCron("0 0 15 * *")
    expect(cronMatches(domOnly, at(2026, 9, 15))).toBe(true)
    expect(cronMatches(domOnly, at(2026, 9, 16))).toBe(false)
  })

  it("treats a starred step like `*/2` as unrestricted, so the day fields AND", () => {
    const oddMondays = parseCron("0 0 */2 * MON")
    expect(cronMatches(oddMondays, at(2026, 9, 7))).toBe(true)
    expect(cronMatches(oddMondays, at(2026, 9, 14))).toBe(false)
    expect(cronMatches(oddMondays, at(2026, 9, 3))).toBe(false)
  })
})

describe("nextCronAfter", () => {
  it("is strictly after — a matching instant does not return itself", () => {
    const now = at(2026, 7, 31, 9, 0)
    expect(nextCronAfter("0 9 * * *", now)).toBe(at(2026, 8, 1, 9, 0))
  })

  it("skips to Monday for a weekday schedule run on Friday evening", () => {
    expect(nextCronAfter("0 9 * * MON-FRI", at(2026, 7, 31, 18, 0))).toBe(at(2026, 8, 3, 9, 0))
  })

  it("crosses a year end", () => {
    expect(nextCronAfter("0 0 1 1 *", at(2026, 12, 31, 12, 0))).toBe(at(2027, 1, 1, 0, 0))
  })

  it("skips a day-of-month that does not exist in short months", () => {
    expect(iso(nextCronAfter("0 0 31 * *", at(2026, 1, 31, 1, 0)))).toBe("2026-03-31 00:00")
  })

  it("throws for an expression that parses but never fires", () => {
    expect(() => nextCronAfter("0 0 30 2 *", at(2026, 1, 1))).toThrow(/never matches/)
  })
})

describe("latestCronAtOrBefore", () => {
  const CREATED = at(2026, 1, 1)

  it("returns the matching instant itself (at-or-before, unlike nextCronAfter)", () => {
    const now = at(2026, 7, 31, 9, 0)
    expect(latestCronAtOrBefore("0 9 * * *", now, CREATED)).toBe(now)
  })

  it("looks backwards past a daemon downtime", () => {
    expect(latestCronAtOrBefore("0 9 * * *", at(2026, 7, 31, 14, 30), CREATED)).toBe(at(2026, 7, 31, 9, 0))
  })

  it("will not reach back before the notBefore bound", () => {
    const created = at(2026, 7, 31, 12, 0)
    expect(latestCronAtOrBefore("0 9 * * *", at(2026, 7, 31, 14, 0), created)).toBeNull()
  })
})

describe("nextCronAfter / latestCronAtOrBefore agree", () => {
  it.each(["*/15 * * * *", "0 9 * * MON-FRI", "0 0 1 * *", "30 6 * * SUN"])(
    "round-trips %s: the next occurrence's own latest-at-or-before is itself",
    (expr) => {
      const start = at(2026, 7, 31, 3, 17)
      const next = nextCronAfter(expr, start)
      expect(latestCronAtOrBefore(expr, next, start)).toBe(next)
    },
  )
})

describe("cronProblem / nextCronRuns", () => {
  it("names the field and the part that is wrong", () => {
    expect(cronProblem("0 9 * * MON-FRI")).toBeNull()
    expect(cronProblem("0 9 * *")).toEqual({ kind: "fields", got: 4 })
    expect(cronProblem("0 25 * * *")).toEqual({ kind: "range", field: "hour", part: "25" })
    expect(cronProblem("0 9 * * FUNDAY")).toEqual({ kind: "invalid", field: "weekday", part: "FUNDAY" })
    expect(cronProblem("*/0 9 * * *")).toEqual({ kind: "invalid", field: "minute", part: "*/0" })
  })

  it("lists the next runs, and none for a date that never comes", () => {
    const friday = at(2026, 7, 31, 14, 0)
    expect(nextCronRuns("0 9 * * MON-FRI", friday, 2).map(iso)).toEqual(["2026-08-03 09:00", "2026-08-04 09:00"])
    expect(nextCronRuns("0 0 31 2 *", friday, 3)).toEqual([])
  })
})
