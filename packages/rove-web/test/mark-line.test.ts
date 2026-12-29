import { expect, test } from "bun:test"
import { MARK_SOURCE, markSaidOf } from "../src/browser/markup/mark-line.ts"

test("what a page says about its marks is cut down to what Rove asked for", () => {
  expect(markSaidOf({ shot: { seen: "yes", left: 1e9, missed: -4 } })).toEqual({
    shot: {
      seen: false,
      left: 1000,
      missed: 0,
      top: 0,
      bottom: 1,
      from: 0,
      to: 1,
      lap: 0,
      head: false,
      foot: false,
      same: false,
    },
  })
  const cut = {
    seen: true,
    left: 1,
    missed: 0,
    top: 0.25,
    bottom: 0.75,
    from: 0.1,
    to: 0.9,
    lap: 0.2,
    head: true,
    foot: true,
    same: true,
  }
  expect(markSaidOf({ shot: cut })).toEqual({ shot: cut })
  expect(markSaidOf({ shot: { ...cut, top: 0.8, from: 2, to: -1, lap: 7 } })).toEqual({
    shot: { ...cut, top: 0, bottom: 1, from: 0, to: 1, lap: 0 },
  })
  expect(markSaidOf({ marks: "all" })).toBeNull()
  expect(markSaidOf(null)).toBeNull()
})

test("the script Desktop puts in a page parses by itself", () => {
  expect(() => new Function(MARK_SOURCE)).not.toThrow()
})
