import { expect, test } from "bun:test"
import { lineRead, readingAt } from "../src/transcript/markdown/reading-place.ts"

const MOST_CHARS = 1500
const wide = Array.from({ length: 60 }, (_, i) => `same start ${"words ".repeat(8000)}${i} "quoted" 中文`)

test("the place kept for a document with very long lines stays small and still finds its line", () => {
  for (const text of [wide.join("\n"), wide.join("\n\n"), wide.join("\r\n")]) {
    const line = text.split("\n").findIndex((one) => one.includes('30 "quoted"')) + 1
    const { source, above, below, ...rest } = readingAt(text, { from: line, to: line + 25 })
    expect(source.length + (above?.length ?? 0) + (below?.length ?? 0)).toBeLessThanOrEqual(MOST_CHARS)
    const kept = JSON.parse(JSON.stringify({ source, above, below, ...rest }))
    expect(lineRead(kept, text)).toBe(line)
    expect(lineRead(kept, `written above\n\n${text}`)).toBe(line + 2)
  }
})
