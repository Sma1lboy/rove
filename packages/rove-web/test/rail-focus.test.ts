import { expect, test } from "bun:test"
import { cursorAfter, holdRail } from "../src/rail/rail-aim.ts"

const rows = (...ids: string[]) => ids.map((id) => ({ id }))

test("cursorAfter lands on the row now at the same index", () => {
  expect(cursorAfter(rows("a", "c"), 1, null)).toBe("c")
})

test("cursorAfter clamps to the new last row when the last one leaves", () => {
  expect(cursorAfter(rows("a", "c"), 2, null)).toBe("c")
})

test("cursorAfter falls back to the selected row, or the first row", () => {
  expect(cursorAfter(rows("a", "b"), -1, "b")).toBe("b")
  expect(cursorAfter(rows("a", "b"), -1, "gone")).toBe("a")
  expect(cursorAfter([], -1, "b")).toBeNull()
})

test("holdRail focuses the rail region that contains the row", () => {
  const calls: unknown[] = []
  const rail = { focus: (options: unknown) => calls.push(options) }
  const row = { closest: (selector: string) => (selector === '[data-tp-region="rail"]' ? rail : null) }
  holdRail(row as unknown as Element)
  expect(calls).toEqual([{ preventScroll: true }])
  holdRail(null)
  holdRail({ closest: () => null } as unknown as Element)
  expect(calls).toHaveLength(1)
})
