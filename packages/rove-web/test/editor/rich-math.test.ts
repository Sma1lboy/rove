import { describe, expect, test } from "bun:test"
import { Fragment, type Node as PmNode } from "@tiptap/pm/model"
import { MarkdownDocument } from "../../src/editor/rich/markdown/document.ts"
import { richSchema } from "../../src/editor/rich/schema.ts"

const schema = richSchema()

function edit(text: string, from: string, to: string): string {
  const md = new MarkdownDocument(schema)
  const result = md.open(text)
  if ("refused" in result) throw new Error(result.refused)
  let done = false
  const walk = (node: PmNode): PmNode => {
    if (!done && node.isText && node.text?.includes(from)) {
      done = true
      return schema.text(
        node.text.replace(from, () => to),
        node.marks,
      )
    }
    if (node.isLeaf) return node
    const kids = Array.from({ length: node.childCount }, (_, i) => walk(node.child(i)))
    return node.copy(Fragment.fromArray(kids))
  }
  const doc = walk(schema.topNodeType.create(null, [...result.nodes]))
  doc.check()
  if (!done) throw new Error(`no ${from}`)
  return md.save(doc)
}

const FORMULAS = {
  "a display formula": "\\[\n\\text{QQ}=\\frac{\\Delta y}{\\Delta w_2}\n=\\frac{a}{b}\n\\]",
  "dollars with rows and dashes": "$$\n\\begin{matrix} QQ \\\\ b \\end{matrix}\n- c_{1}\n$$",
  "spacing commands": "$$\na \\, QQ \\; \\{ c \\}\n$$",
  "brackets inside a sentence": "QQ is \\(y_2 \\, z\\) here",
  "dollars inside a sentence": "QQ is $\\{y\\}$ here",
  "a plain formula in a sentence": "QQ is $x_1 * y_2 * z$ here",
  "a heading": "## QQ \\(a\\)",
  "a list item": "- one\n- QQ \\(a\\,b\\)",
  "a quote": "> QQ\n> \\[\n> a \\\\ b\n> \\]",
  "a table cell": "| a | b |\n| --- | --- |\n| QQ | \\(c\\,d\\) |",
}

describe("formulas in the rich editor", () => {
  test.each(Object.entries(FORMULAS))("%s survives an edit elsewhere and an edit of its own block", (_, block) => {
    const source = `intro\n\n${block}\n\noutro\n`
    expect(edit(source, "outro", "outro!")).toBe(source.replace("outro", "outro!"))
    expect(edit(source, "QQ", "RR")).toBe(source.replace("QQ", "RR"))
  })
})
