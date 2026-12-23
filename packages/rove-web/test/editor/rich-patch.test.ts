import { describe, expect, test } from "bun:test"
import type { Node as PmNode } from "@tiptap/pm/model"
import { EditorState, TextSelection } from "@tiptap/pm/state"
import { MarkdownDocument } from "../../src/editor/rich/markdown/document.ts"
import { replaceText } from "../../src/editor/rich/patch.ts"
import { merged } from "../../src/editor/rich/plugins/offscreen.ts"
import { richSchema } from "../../src/editor/rich/schema.ts"

const schema = richSchema()
const nodesOf = (text: string): readonly PmNode[] => {
  const opened = new MarkdownDocument(schema).open(text)
  return "nodes" in opened ? opened.nodes : []
}

function arrive(before: string, after: string, caret: string): string {
  const doc = schema.topNodeType.create(null, [...nodesOf(before)])
  let at = -1
  doc.descendants((node, pos) => {
    if (node.isText && at < 0 && node.text?.includes(caret)) at = pos + node.text.indexOf(caret) + caret.length
  })
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, at) })
  const { tr } = state
  const target = nodesOf(after)
  replaceText(tr, target)
  expect(tr.doc.eq(schema.topNodeType.create(null, [...target]))).toBe(true)
  const { $head } = tr.selection
  return $head.parent.textBetween(0, $head.parentOffset)
}

describe("a change from outside leaves the cursor in its own text", () => {
  const list = "# Plan\n\n- one\n- two\n- three\n- four\n- five\n\nlast words\n"
  const cases: [name: string, before: string, after: string, caret: string][] = [
    ["items above and below changed", list, list.replace("one", "one!").replace("five", "five!"), "three"],
    [
      "a new paragraph above and an item below",
      list,
      list.replace("- one", "Hello\n\n- one").replace("four", "4"),
      "two",
    ],
    [
      "items added and removed around it",
      list,
      list.replace("- one\n", "").replace("- five", "- six\n- five"),
      "three",
    ],
    ["its own item ticked", "- [ ] ship it\n- [ ] rest\n", "- [x] ship it\n- [ ] rest\n", "ship"],
    ["its own heading level changed", "# Plan it\n\ntext\n", "## Plan it\n\ntext!\n", "Plan"],
    [
      "table cells on both sides changed",
      "| a | b |\n| - | - |\n| c | d |\n| e | f |\n",
      "| a! | b |\n| - | - |\n| c | d |\n| e | f! |\n",
      "c",
    ],
    ["text before it in its own line changed", "say one thing here\n", "say 1 thing here\n", "thing"],
    ["a quote changed around it", "> alpha\n>\n> beta\n>\n> gamma\n", "> ALPHA\n>\n> beta\n>\n> GAMMA\n", "beta"],
  ]
  for (const [name, before, after, caret] of cases)
    test(name, () => expect(arrive(before, after, caret).endsWith(caret)).toBe(true))

  test("the next save changes only what was typed after it", () => {
    const md = new MarkdownDocument(schema)
    const rows = (mark: string) => Array.from({ length: 60 }, (_, i) => `${mark} item ${i}`).join("\n")
    const opened = md.open(`# Long\n\n${rows("*")}\n`)
    let state = EditorState.create({ doc: schema.topNodeType.create(null, "nodes" in opened ? [...opened.nodes] : []) })
    const type = (after: string, text: string) => {
      let at = -1
      state.doc.descendants((node, pos) => {
        if (node.isText && at < 0 && node.text?.includes(after)) at = pos + node.text.indexOf(after) + after.length
      })
      state = state.apply(state.tr.insertText(text, at))
    }
    type("item 5", " mine")
    const sent = md.save(state.doc)
    const text = sent.replace("# Long\n", "# Long\n\nagent\n").replace("item 9", "item  9 theirs")
    const { tr } = state
    md.open(sent)
    md.graft(tr.doc)
    const next = md.open(text)
    replaceText(tr, "nodes" in next ? next.nodes : [])
    md.graft(tr.doc)
    state = state.apply(tr)
    expect(md.save(state.doc)).toBe(text)
    type("item 5 mine", " too")
    expect(md.save(state.doc)).toBe(text.replace("mine", "mine too"))
  })

  test("a list rewritten from scratch still ends up as the file says", () => {
    expect(arrive(list, "1. new\n2. list\n\n> quote\n", "three")).toBeString()
  })
})

test("ranges to lay out stay inside the list, in order, and close small gaps", () => {
  expect(
    merged(
      [
        [400, 500],
        [0, 1],
        [998, 1003],
        [510, 515],
        [-3, 2],
      ],
      1000,
    ),
  ).toEqual([
    [0, 2],
    [400, 515],
    [998, 1000],
  ])
})
