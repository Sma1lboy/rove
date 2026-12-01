import { expect, test } from "bun:test"
import { type Rows, linksAt } from "../src/term-links.ts"

/** Rows as the screen shows them; a `~` prefix marks a row the terminal itself wrapped onto. */
const screen = (...lines: string[]): Rows => ({
  length: lines.length,
  getLine: (y) => {
    const raw = lines[y]
    if (raw === undefined) return undefined
    const text = raw.replace(/^~/, "")
    return { isWrapped: raw.startsWith("~"), getCell: (x) => ({ getChars: () => text[x] ?? "", getWidth: () => 1 }) }
  },
})
const texts = (rows: Rows, y: number) => linksAt(rows, 20, y).map((l) => l.text)

test("a link the engine broke at the row's end opens whole, from either row", () => {
  const rows = screen("see https://a.io/pul", "  l/2462 next")
  expect(texts(rows, 0)).toEqual(["https://a.io/pull/2462"])
  expect(texts(rows, 1)).toEqual(["https://a.io/pull/2462"])
  expect(linksAt(rows, 20, 1)[0]?.range).toEqual({ start: { x: 5, y: 1 }, end: { x: 8, y: 2 } })
})

test("a link that ends before the row's end does not take the next row's words", () => {
  expect(texts(screen("at https://a.io/x", "  Details"), 0)).toEqual(["https://a.io/x"])
})

test("a row the terminal wrapped joins as before, and Chinese punctuation ends the link", () => {
  expect(texts(screen("链接 https://a.io/abcd", "~efg。下一句"), 1)).toEqual(["https://a.io/abcdefg"])
})
