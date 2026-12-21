import { stripHiddenChars } from "@sma1lboy/rove-core/lib/pure/display/hidden-chars.ts"
import { expect, test } from "vitest"

test("visible text that only looks unusual comes through untouched", () => {
  const visible = [
    "family \u{1F468}\u200d\u{1F469}\u200d\u{1F467} and \u{1F44D}\u{1F3FD} \u2764\ufe0f",
    "flag \u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F} of Scotland",
    "\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645",
    "\u0915\u094d\u200d\u0937",
    "\u05e9\u05dc\u05d5\u05dd \u200f world",
    "line\n\ttab",
  ]
  for (const text of visible) expect(stripHiddenChars(text)).toEqual({ text, removed: 0 })
})

test("characters that hide instructions are removed and counted", () => {
  const tags = "\u{E0068}\u{E0069}"
  expect(stripHiddenChars(`a\u200bb\u2060c\ufeffd${tags}`)).toEqual({ text: "abcd", removed: 5 })
  expect(stripHiddenChars("if (admin\u202e\u2066) {")).toEqual({ text: "if (admin) {", removed: 2 })
  expect(stripHiddenChars("ok\u{1F44D}\ufe0f\ufe01\ufe02\u{E0100}")).toEqual({ text: "ok\u{1F44D}\ufe0f", removed: 3 })
  expect(stripHiddenChars("a\u200d \u200cb")).toEqual({ text: "a b", removed: 2 })
})
