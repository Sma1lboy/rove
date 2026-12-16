import { expect, test } from "bun:test"
import { sentenceCase } from "../src/mods/pages-kit.ts"

test("labels the TUI writes in capitals read in sentence case, and nothing else changes", () => {
  const copy = {
    fieldSchedule: "SCHEDULE (FIVE-FIELD CRON)",
    detail: { titleLabel: "TITLE" },
    pr: "PR",
    save: "save & start",
    n: 3,
  }
  expect(sentenceCase(copy)).toEqual({
    fieldSchedule: "Schedule (five-field cron)",
    detail: { titleLabel: "Title" },
    pr: "PR",
    save: "save & start",
    n: 3,
  })
  expect(sentenceCase(copy)).toBe(sentenceCase(copy))
})
