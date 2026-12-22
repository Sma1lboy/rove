import { readSchedule, writeSchedule } from "@sma1lboy/rove-core/automations/cron-core.ts"
import { describe, expect, test } from "vitest"
import {
  CRON_SEGMENTS,
  describeCron,
  joinCron,
  ladderFor,
  moveSegmentCursor,
  setSegment,
  splitCron,
  stepSegment,
} from "../../src/tui/component/cron-segments"

describe("splitCron / joinCron", () => {
  test("round-trips a normal expression", () => {
    expect(splitCron("0 9 * * MON-FRI")).toEqual(["0", "9", "*", "*", "MON-FRI"])
    expect(joinCron(["0", "9", "*", "*", "MON-FRI"])).toBe("0 9 * * MON-FRI")
  })

  test("pads a short expression with stars instead of losing segments", () => {
    expect(splitCron("0 9")).toEqual(["0", "9", "*", "*", "*"])
    expect(splitCron("")).toEqual(["*", "*", "*", "*", "*"])
  })

  test("collapses irregular whitespace", () => {
    expect(splitCron("  0   9  *  * MON ")).toEqual(["0", "9", "*", "*", "MON"])
  })
})

describe("moveSegmentCursor", () => {
  test("clamps at both ends — the row has edges, not a wrap", () => {
    expect(moveSegmentCursor(0, -1)).toBe(0)
    expect(moveSegmentCursor(0, 1)).toBe(1)
    expect(moveSegmentCursor(CRON_SEGMENTS.length - 1, 1)).toBe(CRON_SEGMENTS.length - 1)
  })
})

describe("stepSegment", () => {
  test("walks the ladder and wraps", () => {
    expect(stepSegment("minute", "*", 1)).toBe("*/5")
    expect(stepSegment("minute", "*/5", -1)).toBe("*")
    expect(stepSegment("minute", "*", -1)).toBe("59")
  })

  test("weekday ladder leads with the ranges people actually mean", () => {
    expect(stepSegment("dayOfWeek", "*", 1)).toBe("MON-FRI")
    expect(stepSegment("dayOfWeek", "MON-FRI", 1)).toBe("SAT,SUN")
  })

  test("month ladder uses names, not numbers", () => {
    expect(stepSegment("month", "*", 1)).toBe("JAN")
    expect(ladderFor("month")).toContain("DEC")
  })

  test("a hand-typed value off the ladder lands on an end rather than being rewritten", () => {
    expect(stepSegment("hour", "17-23", 1)).toBe("*")
    expect(stepSegment("hour", "17-23", -1)).toBe("23")
  })

  test("is case-insensitive about names", () => {
    expect(stepSegment("dayOfWeek", "mon-fri", 1)).toBe("SAT,SUN")
  })

  test("every ladder starts at `*` so clearing a segment is one step away", () => {
    expect(CRON_SEGMENTS.map((segment) => ladderFor(segment)[0])).toEqual(CRON_SEGMENTS.map(() => "*"))
  })
})

describe("setSegment", () => {
  test("replaces one field and leaves the rest", () => {
    expect(setSegment("0 9 * * MON-FRI", 1, "18")).toBe("0 18 * * MON-FRI")
  })

  test("ignores an out-of-range index instead of corrupting the expression", () => {
    expect(setSegment("0 9 * * *", 9, "x")).toBe("0 9 * * *")
    expect(setSegment("0 9 * * *", -1, "x")).toBe("0 9 * * *")
  })
})

describe("describeCron", () => {
  test("names the shapes people schedule", () => {
    expect(describeCron("0 9 * * MON-FRI")).toBe("weekdays at 09:00")
    expect(describeCron("0 9 * * SAT,SUN")).toBe("weekends at 09:00")
    expect(describeCron("30 6 * * *")).toBe("every day at 06:30")
  })

  test.each([
    ["MON", "Mondays"],
    ["TUE", "Tuesdays"],
    ["WED", "Wednesdays"],
    ["THU", "Thursdays"],
    ["FRI", "Fridays"],
    ["SAT", "Saturdays"],
    ["SUN", "Sundays"],
  ])("pluralizes %s as %s", (code, name) => {
    expect(describeCron(`0 9 * * ${code}`)).toBe(`${name} at 09:00`)
  })

  test("names several weekdays, numbered weekdays and a day of the month", () => {
    expect(describeCron("0 9 * * MON,WED")).toBe("Mondays, Wednesdays at 09:00")
    expect(describeCron("0 9 * * 1-5")).toBe("weekdays at 09:00")
    expect(describeCron("0 9 1 * *")).toBe("day 1 of each month at 09:00")
  })

  test("adds 'every day' only to a specific time — an every-N phrase already recurs", () => {
    expect(describeCron("*/15 * * * *")).toBe("every 15m")
    expect(describeCron("0 */6 * * *")).toBe("every 6h")
    expect(describeCron("* * * * *")).toBe("every minute")
    expect(describeCron("30 * * * *")).toBe("hourly at :30")
  })

  test("stays silent on an hourly list/range minute instead of naming a false time", () => {
    expect(describeCron("15,45 * * * *")).toBeNull()
    expect(describeCron("10-20 * * * *")).toBeNull()
    expect(describeCron("15 * * * *")).toBe("hourly at :15")
  })

  test("stays silent rather than describing a shape it does not model", () => {
    expect(describeCron("0 9 1 * MON")).toBeNull()
    expect(describeCron("0 9 * JAN *")).toBeNull()
    expect(describeCron("0 9-17 * * *")).toBeNull()
  })
})

describe("readSchedule / writeSchedule", () => {
  test.each([
    ["0 9 * * MON-FRI", { kind: "weekdays", time: "09:00" }],
    ["30 18 * * *", { kind: "daily", time: "18:30" }],
    ["0 9 * * MON", { kind: "weekly", days: [1], time: "09:00" }],
    ["5 7 * * WED,SAT,SUN", { kind: "weekly", days: [3, 6, 0], time: "07:05" }],
    ["0 9 31 * *", { kind: "monthly", day: 31, time: "09:00" }],
    ["0 */2 * * *", { kind: "interval", unit: "hour", every: 2 }],
    ["0 * * * *", { kind: "interval", unit: "hour", every: 1 }],
    ["*/15 * * * *", { kind: "interval", unit: "minute", every: 15 }],
  ] as const)("%s reads as a choice and writes back the same", (expression, pick) => {
    expect(readSchedule(expression)).toEqual(pick)
    expect(writeSchedule(pick)).toBe(expression)
  })

  test("reads other spellings of the same schedule", () => {
    expect(readSchedule("00 09 * * 1-5")).toEqual({ kind: "weekdays", time: "09:00" })
    expect(readSchedule("0 9 * * 7")).toEqual({ kind: "weekly", days: [0], time: "09:00" })
  })

  test.each([
    "0 9 1 * MON",
    "0 9 */2 * MON",
    "0 9 * JAN *",
    "0 9,18 * * *",
    "0 9-17 * * *",
    "0 */5 * * *",
    "*/7 * * * *",
    "30 */2 * * *",
    "* * * * *",
    "0 */2 * * MON-FRI",
    "15 * * * *",
    "0 9 1-31 * MON",
    "0 9 * *",
    "",
  ])("leaves %s to Custom", (expression) => {
    expect(readSchedule(expression)).toBeNull()
  })
})
