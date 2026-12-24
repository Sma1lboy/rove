import { expect, test } from "bun:test"

const g = globalThis as Record<string, unknown>
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: { language: "en-US", languages: ["en-US"], platform: "Linux", userAgent: "bun" },
})
g.localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} }
const { markNoticeStep } = await import("../src/shell/status-mark-notice.ts")
const { usedBefore } = await import("../src/desktop/seen-version.ts")

const MARKS = "0.9.285"

test("a new user is not told that something changed", () => {
  expect(usedBefore(MARKS, null)).toBe(false)
  expect(markNoticeStep(true, 0, "both", usedBefore(MARKS, null))).toBe("wait")
  expect(markNoticeStep(true, 1, "both", usedBefore(MARKS, "0.9.345"))).toBe("wait")
})

test("a new user whose first session came from the command line is not told either", () => {
  expect(markNoticeStep(true, 1, "both", usedBefore(MARKS, null))).toBe("wait")
})

test("someone who used a version with the old look is told once, unless they already have it back", () => {
  const saw = usedBefore(MARKS, "0.9.284")
  expect(markNoticeStep(true, 3, "both", saw)).toBe("tell")
  expect(markNoticeStep(false, 3, "both", saw)).toBe("wait")
  expect(markNoticeStep(true, 3, "dots", saw)).toBe("settle")
})
