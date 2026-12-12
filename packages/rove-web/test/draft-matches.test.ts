import { expect, test } from "bun:test"
import { draftMatches } from "../src/draft-matches.ts"

test("matches identify the exact occurrence in textarea coordinates, including CRLF and Unicode", () => {
  const text = "📌 Café\r\nİstanbul [a.b] [A.B]\r预算 [a.b]"
  const hits = draftMatches(text, "[a.b]", 10)
  expect(hits.map((hit) => hit.line)).toEqual([2, 2, 3])
  const normalized = text.replace(/\r\n?/g, "\n")
  expect(hits.map(({ start, match }) => normalized.slice(start, start + match.length))).toEqual([
    "[a.b]",
    "[A.B]",
    "[a.b]",
  ])
  expect(hits[1].start).toBe(normalized.indexOf("[A.B]"))
})

test("literal searches and bounded pages do not hide later occurrences", () => {
  expect(draftMatches("aXb", "a.b", 1)).toEqual([])
  expect(draftMatches("abc", " ", 1)).toEqual([])
  const draft = "📌\n".repeat(35)
  expect(draftMatches(draft, "📌", 13)).toHaveLength(13)
  expect(draftMatches(draft, "📌", 25).at(-1)?.line).toBe(25)
})

test("a hit near the end of a long line includes nearby context without the whole line", () => {
  const [hit] = draftMatches(`${"notes ".repeat(500)}green tea today`, "tea", 1)
  expect(hit.before).toEndWith("green ")
  expect(hit.after).toBe(" today")
  expect(hit.before.length).toBeLessThan(40)
})
