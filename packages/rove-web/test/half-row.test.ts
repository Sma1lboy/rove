import { expect, test } from "bun:test"
import { halfRowCut } from "../src/ui/chat/half-row.ts"

const rows = [81, 81, 60, 44].map((height, i, all) => ({
  height,
  top: all.slice(0, i).reduce((sum, h) => sum + h + 8, 0),
}))

test("a capped list ends in the middle of the last row that half fits", () => {
  expect(halfRowCut(rows, 230)).toBe(208)
  expect(halfRowCut(rows, 207)).toBe(130)
  expect(halfRowCut(rows, 20)).toBeNull()
})
