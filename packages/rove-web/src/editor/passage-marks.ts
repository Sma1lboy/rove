import { type EditorState, StateEffect, StateField } from "@codemirror/state"
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view"
import type { Passage } from "./passage.ts"

export const markPassages = StateEffect.define<readonly Passage[]>()

const MARK = Decoration.mark({ class: "cm-passage" })

function marksOf(state: EditorState, passages: readonly Passage[]): DecorationSet {
  const ranges = passages.flatMap(({ from, to, text }) => {
    if (from < 1 || from > state.doc.lines) return []
    const start = state.doc.line(from).from
    const end = state.doc.line(Math.min(to, state.doc.lines)).to
    const found = state.doc.sliceString(start, end).indexOf(text.replace(/\r\n/g, "\n"))
    const at = start + Math.max(found, 0)
    const until = found < 0 ? end : Math.min(end, at + text.replace(/\r\n/g, "\n").length)
    return at < until ? [MARK.range(at, until)] : []
  })
  return Decoration.set(ranges, true)
}

export const passageMarks = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, transaction) {
    const asked = transaction.effects.filter((effect) => effect.is(markPassages)).at(-1)
    return asked ? marksOf(transaction.state, asked.value) : marks.map(transaction.changes)
  },
  provide: (field) => EditorView.decorations.from(field),
})
