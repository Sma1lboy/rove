import { expect, test } from "bun:test"
import { fileEdit } from "../src/bot-file.tsx"

test("changing one fact leaves other line breaks and trailing Markdown spaces byte-for-byte intact", () => {
  const before = "# Rules\r\n- 早茶  \r\n- Report at 8\n- [Travel](memory/trip.md)\r\n- Coffee 🧋"
  const next = before.replaceAll("\r\n", "\n").replace("8", "9")
  expect(fileEdit(before, next, next.indexOf("9") + 1, before)).toBe(before.replace("8", "9"))
})

test("the caret disambiguates deleting one of two adjacent line breaks", () => {
  const original = "one\r\n\ntwo"
  expect(fileEdit(original, "one\ntwo", 3, original)).toBe("one\ntwo")
  expect(fileEdit(original, "one\ntwo", 4, original)).toBe("one\r\ntwo")
})

test("new lines follow the local convention and clearing a file does not forget its original format", () => {
  const before = "a\r\nb\nc"
  expect(fileEdit(before, "a\nb\nnew\nc", 8, before)).toBe("a\r\nb\nnew\nc")
  expect(fileEdit(before, "a\nb\nc\n", 6, before)).toBe("a\r\nb\nc\n")
  expect(fileEdit("", "new\ntext", 8, before)).toBe("new\r\ntext")
  expect(fileEdit("a\rb", "a\nb\nc", 5, "a\rb")).toBe("a\rb\rc")
  expect(fileEdit("a\nb", "a\nb\nc", 5, "a\nb")).toBe("a\nb\nc")
})

test("a multiline replacement retains unchanged suffix separators and does not manufacture a final newline", () => {
  const before = "a\r\nb\nc\rd\r\ne"
  expect(fileEdit(before, "a\nshort\nd\ne", 7, before)).toBe("a\r\nshort\rd\r\ne")
  expect(fileEdit(before, "", 0, before)).toBe("")
})

test("deleting text between a bare carriage return and a line feed keeps both visible breaks", () => {
  const original = "one\rtwo\nthree"
  const next = "one\n\nthree"
  expect(fileEdit(original, next, 4, original).replace(/\r\n?/g, "\n")).toBe(next)
})
