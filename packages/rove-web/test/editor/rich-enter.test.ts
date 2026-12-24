import { afterAll, beforeAll, expect, test } from "bun:test"
import { TextSelection } from "@tiptap/pm/state"
import { deleteAcross } from "../../src/editor/rich/blocks.ts"
import type { TextDoc } from "../../src/editor/text-doc.ts"
import { fakeNavigator, mount } from "./rich-stand.ts"

let restore = () => {}
beforeAll(() => {
  restore = fakeNavigator()
})
afterAll(() => restore())

const open = (text: string) => mount({ state: { get: () => ({ text }) }, edit: () => {} } as unknown as TextDoc)

const documents = [
  "# Head\n\n## two\n\nlast\n",
  "one\n\n- item\n- b\n\npara\n",
  "- a\n  - b\n    - c\n- [ ] d\n\npara\n",
  "> q1\n>\n> - q2\n\npara\n",
  "one\n\n```\ncode\n```\n\nend\n",
  "one\n\n| a | b |\n| - | - |\n| c | d |\n\nend\n",
]

for (const text of documents)
  test(`Enter over any selection across blocks of ${JSON.stringify(text)}`, () => {
    const spots: number[] = []
    const shape = open(text)
    shape.real.state.doc.descendants((node, pos) => {
      if (node.isTextblock) for (let i = 0; i <= node.content.size; i++) spots.push(pos + 1 + i)
    })
    shape.real.destroy()
    for (const from of spots)
      for (const to of spots.filter((one) => one > from)) {
        const { real } = open(text)
        real.view.dispatch(real.state.tr.setSelection(TextSelection.create(real.state.doc, from, to)))
        const enter = () => {
          deleteAcross(real)
          real.commands.splitBlock()
          real.state.doc.check()
        }
        expect(enter, `${from} to ${to}`).not.toThrow()
        real.destroy()
      }
  })
