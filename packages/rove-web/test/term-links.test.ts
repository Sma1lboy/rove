import { expect, test } from "bun:test"
import { type Rows, linksAt } from "../src/terminal/xterm/term-links.ts"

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

test("a link that ends exactly at the row's end leaves the prose, list item or outdented row under it alone", () => {
  for (const next of ["Then run the tests", "- second item", "  and check the log", "2. next step"])
    expect(texts(screen("at https://a.io/docs", next), 0)).toEqual(["https://a.io/docs"])
  expect(texts(screen("  https://a.io/docs1", "x/y.md"), 0)).toEqual(["https://a.io/docs1"])
})

test("the rest of a broken link is taken up to the bracket, comma or Chinese text after it", () => {
  for (const [next, whole] of [
    ["  th/README.md)", "https://a.io/path/README.md"],
    ["  th)", "https://a.io/path"],
    ["  th/x, and more", "https://a.io/path/x"],
    ["  th/x，然后", "https://a.io/path/x"],
  ] as const)
    expect(texts(screen("saw https://a.io/pa".padStart(20), next), 0)).toEqual([whole])
})
