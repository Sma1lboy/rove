import { expect, test } from "bun:test"
import { MARK_SOURCE, markSaidOf } from "../src/browser/markup/mark-line.ts"

test("what a page says about its marks is cut down to what Rove asked for", () => {
  expect(markSaidOf({ shot: { seen: "yes", left: 1e9, missed: -4 } })).toEqual({
    shot: { seen: false, left: 1000, missed: 0 },
  })
  expect(markSaidOf({ marks: "all" })).toBeNull()
  expect(markSaidOf(null)).toBeNull()
})

test("the script Desktop puts in a page parses by itself", () => {
  expect(() => new Function(MARK_SOURCE)).not.toThrow()
})
