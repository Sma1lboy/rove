import { expect, test } from "bun:test"
import { memoryFacts } from "../src/memory-facts.ts"

test("correction preserves all other Markdown, bullet spacing, CRLF and the final newline state", () => {
  const prefix = "# Notes\r\n\r\n- Coffee  \r\n"
  const suffix = "  \r\n+ Milk"
  const facts = memoryFacts(`${prefix}*  Tea${suffix}`)
  const tea = facts.unique[1]
  expect(facts.change(tea, "绿茶")).toBe(`${prefix}*  绿茶${suffix}`)
  expect(facts.change(tea, null)).toBe(`${prefix}+ Milk`)
  expect(facts.change(facts.unique[2], null)).toBe(`${prefix}*  Tea  \r\n`)
})

test("duplicate lines and near-identical bullets cannot be targeted, including across headings", () => {
  const facts = memoryFacts("- A  note\n* Coffee\n## More\n+ a note\n- Coffee\n- Tea\n")
  expect(facts.unique.map((fact) => fact.body)).toEqual(["Tea"])
  for (const draft of ["", "TEA\n", "a note", " coffee ", "Tea", "# header", "a\nb", "- second", "[ ] task"]) {
    expect(facts.change(facts.unique[0], draft)).toBeNull()
  }
})

test("the selection belongs to a specific file snapshot, never a line number or a search result", () => {
  const previous = memoryFacts("- Tea\n- Coffee")
  const latest = memoryFacts("- Coffee\n- Tea")
  expect(latest.change(previous.unique[0], null)).toBeNull()
  expect(latest.change(previous.unique[0], "Water")).toBeNull()
  const single = memoryFacts("- Tea")
  expect(single.change(single.unique[0], null)).toBe("")
})

test.each([
  "- multi\ncontinued",
  "- parent\n  - child",
  "    - code",
  "- [x] task",
  "~~~\n- example\n~~~",
  "<!--\n- hidden\n-->",
  "---\n- metadata\n---",
  "> - quoted",
  "1. ordered",
  "- **bold**",
])("complex Markdown stays in the whole-file editor: %s", (text) => {
  expect(memoryFacts(text).unique).toEqual([])
})
