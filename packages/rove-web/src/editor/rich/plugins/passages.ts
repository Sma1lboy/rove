import type { Editor } from "@tiptap/core"
import { Plugin, PluginKey, Selection } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import { RICH_NOTED } from "../../../ui/controls/rich-text.ts"
import type { Passage } from "../../passage.ts"
import type { MarkdownDocument } from "../markdown/document.ts"
import { passageRanges } from "../markdown/passages.ts"
import { scrollToPos } from "./offscreen.ts"

const key = new PluginKey<DecorationSet>("rich-passages")

export const passagesPlugin = (): Plugin<DecorationSet> =>
  new Plugin<DecorationSet>({
    key,
    state: {
      init: () => DecorationSet.empty,
      apply: (tr, marks) => (tr.getMeta(key) as DecorationSet | undefined) ?? marks.map(tr.mapping, tr.doc),
    },
    props: { decorations: (state) => key.getState(state) },
  })

export function markPassages(editor: Editor, markdown: MarkdownDocument, passages: readonly Passage[]): void {
  const { state, view, schema } = editor
  if (passages.length === 0 && key.getState(state) === DecorationSet.empty) return
  const marks = passageRanges(markdown.blocks(state.doc), schema, passages).flatMap((range) =>
    range ? [Decoration.inline(range.from, range.to, { class: RICH_NOTED, "data-passage": "" })] : [],
  )
  view.dispatch(state.tr.setMeta(key, DecorationSet.create(state.doc, marks)))
}

export function showPassage(editor: Editor, markdown: MarkdownDocument, passage: Passage): void {
  const blocks = markdown.blocks(editor.state.doc)
  const [range] = passageRanges(blocks, editor.schema, [passage])
  const pos = range?.from ?? blocks.filter(({ line }) => line <= passage.from).at(-1)?.pos
  if (pos === undefined) return
  const { state, view } = editor
  view.dispatch(state.tr.setSelection(Selection.near(state.doc.resolve(pos))))
  scrollToPos(view, pos, "center")
}
