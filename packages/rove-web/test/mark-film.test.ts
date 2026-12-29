import { expect, test } from "bun:test"
import { type Rows, lapOf, trimOf } from "../src/browser/markup/mark-film.ts"

const WIDE = 96
const page = (row: number, x: number) => ((row * 37 + x * 11 + ((row >> 3) % 5) * 60) % 200) + 20

function rows(from: number, tall: number, paint: (row: number, x: number) => number = page): Rows {
  const data = new Uint8ClampedArray(WIDE * tall * 4)
  for (let y = 0; y < tall; y++)
    for (let x = 0; x < WIDE; x++) data.fill(paint(from + y, x), (y * WIDE + x) * 4, (y * WIDE + x) * 4 + 3)
  return { data, width: WIDE, height: tall }
}

test("two pictures of one page join where the second repeats the end of the first", () => {
  expect(lapOf(rows(100, 84), rows(120, 84), 64)).toBe(64)
  expect(lapOf(rows(100, 84), rows(122, 84), 64)).toBe(62)
  expect(lapOf(rows(100, 84), rows(117, 84), 64)).toBe(67)
})

test("a plain stretch joins at the rows the page said", () => {
  const blank = () => 240
  expect(lapOf(rows(0, 84, blank), rows(0, 84, blank), 64)).toBe(64)
})

test("they are not joined when something in the repeated rows is not the same", () => {
  const badge = (row: number, x: number) => (x >= 40 && x < 56 && row >= 150 && row < 166 ? 0 : page(row, x))
  expect(lapOf(rows(100, 84), rows(120, 84, badge), 64)).toBeNull()
  expect(lapOf(rows(100, 84), rows(140, 84), 64)).toBeNull()
  expect(lapOf(rows(100, 84), { ...rows(120, 84), width: WIDE / 2 }, 64)).toBeNull()
})

test("an edge that cuts through a line of text moves in to the gap between lines", () => {
  const lines = (row: number, x: number) => (row % 20 < 12 ? page(row, x) : 250)
  expect(trimOf(rows(5, 200, lines), 16, true, true)).toEqual([8, 6])
  expect(trimOf(rows(5, 200, lines), 16, false, false)).toEqual([0, 0])
  expect(trimOf(rows(5, 200), 16, true, true)).toEqual([0, 0])
  expect(trimOf(rows(5, 40, lines), 16, true, true)).toEqual([0, 0])
})
