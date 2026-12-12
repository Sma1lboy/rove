import { expect, test } from "bun:test"
import { memoryAppend } from "../src/preserve-facts.ts"

test("preview just the new facts and preserve the draft, including Markdown spacing", () => {
  const original = "# Profile\n- Tea"
  const draft = "# Profile\n\n- Coffee  \n"
  const added = "- Friday off\n- Reads email\n"
  expect(memoryAppend(original, `${original}\n${added}`, draft)).toEqual({ added, combined: `${draft}${added}` })
})

test("a second save race adds only what arrived since the first review", () => {
  const latest = "- Friday off\r\n"
  const first = memoryAppend("", latest, "- Tea")
  expect(first?.combined).toBe("- Tea\r\n- Friday off\r\n")
  expect(memoryAppend(latest, `${latest}- 新增`, first?.combined ?? "")).toEqual({
    added: "- 新增",
    combined: "- Tea\r\n- Friday off\r\n- 新增",
  })
})

test.each([
  "",
  "- Tea",
  "- Tea and coffee\n- Friday off",
  "- Water\n- Friday off",
  "- Tea\n- friday OFF\n- Friday off",
  "- Tea\n-  Friday off",
  "- Tea\n- Tea",
  "- Tea\n- COFFEE",
  "- Tea\n- Friday off\n  - nested",
  "- Tea\n- Friday off\ncontinuation",
  "- Tea\n- [ ] Buy coffee",
  "- Tea\n# Notes",
])("keep manual conflict handling for ambiguous changes: %j", (latest) => {
  expect(memoryAppend("- Tea", latest, "* Coffee")).toBeNull()
})

test("do not append to a cleared draft or inside a code block", () => {
  for (const draft of ["", "  ", "~~~\ncode"]) expect(memoryAppend("- Tea", "- Tea\n- Water", draft)).toBeNull()
})
