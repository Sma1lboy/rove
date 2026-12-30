import { afterAll, beforeAll, expect, test } from "bun:test"
import { TextSelection } from "@tiptap/pm/state"
import { hasWords, showsBar } from "../../src/editor/rich/shows-bar.ts"
import type { TextDoc } from "../../src/editor/text-doc.ts"
import { fakeNavigator, mount } from "./rich-stand.ts"

let restore = () => {}
beforeAll(() => {
  restore = fakeNavigator()
})
afterAll(() => restore())

test("an editor with words selected but no view on the page shows no selection bar", () => {
  const doc = { state: { get: () => ({ text: "First words.\n" }) }, edit: () => {} } as unknown as TextDoc
  const { real } = mount(doc)
  real.view.dispatch(real.state.tr.setSelection(TextSelection.create(real.state.doc, 1, 6)))
  expect(hasWords(real)).toBe(true)
  expect(showsBar(real)).toBe(false)
})
