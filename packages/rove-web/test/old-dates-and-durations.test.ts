import { expect, test } from "bun:test"
import { t } from "../src/i18n/index.ts"
import { day, dayClock } from "../src/lib/when.ts"
import { duration } from "../src/transcript/transcript-parts.tsx"

const DAY = 86_400_000

test("a date more than half a year away in either direction shows its year", () => {
  for (const show of [day, dayClock]) {
    const near = Date.now() - 30 * DAY
    expect(show(near)).not.toContain(String(new Date(near).getFullYear()))
    for (const far of [Date.now() - 300 * DAY, Date.now() + 300 * DAY])
      expect(show(far)).toContain(String(new Date(far).getFullYear()))
  }
})

test("a duration never shows 60 seconds or 60 minutes", () => {
  const shown = [9_940, 9_960, 59_400, 59_600, 119_700, 3_599_400, 3_599_600, 7_380_000].map(duration)
  expect(shown).toEqual(["9.9s", "10s", "59s", "1m 00s", "2m 00s", "59m 59s", "1h 00m", "2h 03m"])
})

test("one routine needs you, several need you", () => {
  expect(t("pages.routinesNeedYouCount", { count: 1, total: 3 })).toBe("1 of 3 needs you")
  expect(t("pages.routinesNeedYouCount", { count: 2, total: 3 })).toBe("2 of 3 need you")
})
