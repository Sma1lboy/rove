import { expect, test } from "bun:test"
import { firstBelow } from "../src/transcript/transcript-place.ts"

test("the row being read is the first whose bottom is under the top edge", () => {
  const bottoms = [-900, -400, -20, 0, 1, 30, 400]
  const at = (top: number) => firstBelow(bottoms.length, (i) => bottoms[i] ?? 0, top)
  expect(at(0)).toBe(5)
  expect(at(-500)).toBe(1)
  expect(at(1000)).toBe(bottoms.length)
  expect(firstBelow(0, () => 0, 0)).toBe(0)
})
