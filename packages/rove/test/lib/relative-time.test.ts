import { relativeAge, relativeAgo, relativeBuckets } from "@sma1lboy/rove-core/lib/pure/display/relative-time.ts"
import { describe, expect, test } from "vitest"

const MIN = 60_000
const NOW = Date.parse("2026-07-27T12:00:00.000Z")

describe("relativeBuckets", () => {
  test("each step FLOORS, so a countdown never overstates headroom", () => {
    expect(relativeBuckets(100 * MIN).hours).toBe(1)
    expect(relativeBuckets(36 * 60 * MIN).days).toBe(1)
    expect(relativeBuckets(90 * MIN).hours).toBe(1)
    expect(relativeBuckets(119 * MIN).hours).toBe(1)
    expect(relativeBuckets(120 * MIN).hours).toBe(2)
    expect(relativeBuckets(59_999).minutes).toBe(0)
    expect(relativeBuckets(60_000).minutes).toBe(1)
  })
})

describe("relativeAge", () => {
  test("steps through seconds, minutes, hours, and days", () => {
    expect(relativeAge(NOW - 3_000, NOW)).toBe("3s")
    expect(relativeAge(NOW - 5 * 60_000, NOW)).toBe("5m")
    expect(relativeAge(NOW - 3 * 3_600_000, NOW)).toBe("3h")
    expect(relativeAge(NOW - 2 * 86_400_000, NOW)).toBe("2d")
  })

  test("clamps a clock-skewed future stamp to 0s", () => {
    expect(relativeAge(NOW + 5000, NOW)).toBe("0s")
  })

  test("reads the same instant as the bucket consumers do", () => {
    expect(relativeAge(NOW - 100_000, NOW)).toBe("1m")
    expect(relativeAge(NOW - 100 * MIN, NOW)).toBe("1h")
  })
})

describe("relativeAgo", () => {
  const spans = [3_000, 5 * MIN, 3 * 60 * MIN, 28 * 24 * 60 * MIN]
  const inLanguage = (locale: string) => spans.map((span) => relativeAgo(NOW - span, locale, NOW))

  test("English keeps the short form", () => {
    expect(inLanguage("en-US")).toEqual(["3s ago", "5m ago", "3h ago", "28d ago"])
  })

  test("Chinese spells the unit out", () => {
    expect(inLanguage("zh-CN")).toEqual(["3 秒前", "5 分钟前", "3 小时前", "28 天前"])
  })

  test("a clock-skewed future stamp is never in the future", () => {
    expect(relativeAgo(NOW + 5000, "en-US", NOW)).toBe("0s ago")
  })
})
