import { describe, expect, test } from "bun:test"
import type { Node as PmNode } from "@tiptap/pm/model"
import { MarkdownDocument } from "../../src/editor/rich/markdown/document.ts"
import { passageRanges } from "../../src/editor/rich/markdown/passages.ts"
import { richSchema } from "../../src/editor/rich/schema.ts"

const schema = richSchema()
const TEXT = `---
owner: web
---

# Release plan

Ship the **login fix** first.

- one
- Ship it
  - Ship it
- three

| Who | What |
| --- | ---- |
| Ana | Ship it |

> Said twice
>
> Said twice

\`\`\`ts
const ship = "it"
\`\`\`

***

<b>raw</b>
`

function open(text: string): { md: MarkdownDocument; doc: PmNode } {
  const md = new MarkdownDocument(schema)
  const opened = md.open(text)
  if ("refused" in opened) throw new Error(opened.refused)
  return { md, doc: (schema.nodes.doc as NonNullable<typeof schema.nodes.doc>).create(null, [...opened.nodes]) }
}

function marked(text: string, from: number, to: number, words: string): string | null {
  const { md, doc } = open(text)
  const [range] = passageRanges(md.blocks(doc), schema, [{ from, to, text: words }])
  return range ? doc.textBetween(range.from, range.to, "|") : null
}

describe("a passage of the file is found in the formatted text", () => {
  for (const [what, from, to, words, want] of [
    ["words as they are shown", 7, 7, "login fix first", "login fix first"],
    ["words as they are written", 7, 7, "the **login fix** first.", "the login fix first."],
    ["words that are no longer there", 7, 7, "gone", "Ship the login fix first."],
    ["the list item on its own line", 10, 10, "Ship it", "Ship it"],
    ["several items", 9, 10, "- one\n- Ship it", "one|Ship it"],
    ["a table cell", 16, 16, "Ship it", "Ship it"],
    ["code", 23, 23, 'const ship = "it"', 'const ship = "it"'],
    ["raw HTML", 28, 28, "<b>raw</b>", "raw"],
    ["frontmatter", 2, 2, "owner: web", "owner: web"],
    ["a line across blocks", 5, 7, "# Release plan\n\nShip the", "Release plan|Ship the"],
    ["a line with no words", 26, 26, "***", null],
    ["lines past the end", 90, 91, "x", null],
  ] as const)
    test(what, () => expect(marked(TEXT, from, to, words)).toBe(want))

  test("the line picks between equal words", () => {
    const { md, doc } = open(TEXT)
    const at = (line: number) =>
      passageRanges(md.blocks(doc), schema, [{ from: line, to: line, text: "Ship it" }])[0]?.from
    expect(at(10)).toBeLessThan(at(11) as number)
    const said = (line: number) =>
      passageRanges(md.blocks(doc), schema, [{ from: line, to: line, text: "Said twice" }])[0]?.from
    expect(said(18)).toBeLessThan(said(20) as number)
  })

  test("the line picks between equal lines of one code block", () => {
    const { md, doc } = open("```sh\nnpm test\nbuild\nnpm test\n```\n")
    const at = (line: number) => passageRanges(md.blocks(doc), schema, [{ from: line, to: line, text: "npm test" }])[0]
    expect([at(2)?.from, at(4)?.from]).toEqual([1, 16])
  })

  test("Windows line endings and a byte order mark change nothing", () => {
    expect(marked(`\uFEFF${TEXT.replaceAll("\n", "\r\n")}`, 10, 10, "Ship it")).toBe("Ship it")
  })

  test("every block knows its line", () => {
    const { md, doc } = open(TEXT)
    const lines = TEXT.split("\n")
    for (const { line, raw } of md.blocks(doc)) expect(lines[line - 1]).toBe(raw.split("\n")[0] as string)
  })
})
