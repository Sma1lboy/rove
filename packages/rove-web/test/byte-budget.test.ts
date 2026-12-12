import { expect, test } from "bun:test"
import { BOT_FILE_LIMIT } from "@sma1lboy/rove-core/bots/file-limit.ts"
import { excessStart, fileBudget } from "../src/ui/byte-budget.tsx"

test("the bot editor uses the same UTF-8 byte budget as the file writer", () => {
  const full = `${"a".repeat(BOT_FILE_LIMIT - 4)}🧋`
  expect(fileBudget(full)).toBe(0)
  expect(fileBudget(full.slice(0, -2))).toBe(4)
  expect(fileBudget(`${full}蓝莓派`)).toBe(-9)
  expect(excessStart(`${full}蓝莓派`)).toBe(full.length)
})

test.each(["中", "🧋", "e\u0301", "👩‍💻"])("excess selection never cuts through %s", (cluster) => {
  const prefix = "a".repeat(BOT_FILE_LIMIT - 1)
  const draft = `${prefix}${cluster}tail`
  const start = excessStart(draft)
  expect(draft.slice(start)).toBe(`${cluster}tail`)
  expect(fileBudget(draft.slice(0, start))).toBe(1)
})
