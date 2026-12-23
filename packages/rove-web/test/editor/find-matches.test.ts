import { expect, test } from "bun:test"
import { type FindAsk, matchBeside, matchNear, matchesOf, placeOf } from "../../src/editor/find-matches.ts"

const find = (text: string, search: string, more: Partial<FindAsk> = {}) =>
  matchesOf(text, { search, caseSensitive: false, regexp: false, wholeWord: false, wordChars: "", ...more })

test("next and previous visit every match in turn and go round", () => {
  for (const all of [
    find("aXbXcX", "x"),
    find("one\ntwo\n", "^", { regexp: true }),
    find("aa b", "a*", { regexp: true }),
  ]) {
    const many = all.length / 2
    expect(many).toBeGreaterThan(1)
    for (const forward of [true, false]) {
      let here = matchNear(all, 0) as { from: number; to: number }
      const seen: (number | null)[] = []
      for (let i = 0; i < many; i++) {
        seen.push(placeOf(all, here))
        here = matchBeside(all, here, forward) as { from: number; to: number }
      }
      expect(new Set(seen).size).toBe(many)
      expect(placeOf(all, here)).toBe(1)
    }
  }
})

test("from a cursor between matches, next is after it and previous before it", () => {
  const all = find("x..x..x", "x")
  expect(matchBeside(all, { from: 2, to: 2 }, true)).toEqual({ from: 3, to: 4 })
  expect(matchBeside(all, { from: 2, to: 2 }, false)).toEqual({ from: 0, to: 1 })
  expect(matchBeside(all, { from: 7, to: 7 }, true)).toEqual({ from: 0, to: 1 })
  expect(matchBeside(all, { from: 0, to: 0 }, false)).toEqual({ from: 6, to: 7 })
})

test("an unfinished regular expression matches nothing", () => {
  expect(find("(", "(", { regexp: true }).length).toBe(0)
  expect(matchNear(find("a", "b"), 0)).toBeNull()
})

test("a whole word follows the language's own word characters", () => {
  expect(find("$a a", "a", { wholeWord: true }).length).toBe(4)
  expect(find("$a a", "a", { wholeWord: true, wordChars: "$" }).length).toBe(2)
})
