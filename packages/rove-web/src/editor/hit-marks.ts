import { type EditorState, StateEffect, StateField } from "@codemirror/state"
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view"
import { type FilePlace, jumpRanges } from "../browser/file-jump.ts"

export const markHit = StateEffect.define<FilePlace | undefined>()

const MARK = Decoration.mark({ class: "cm-hit" })

function marksOf({ doc }: EditorState, place: FilePlace | undefined): DecorationSet {
  if (!place || place.line > doc.lines) return Decoration.none
  const line = doc.line(place.line)
  return Decoration.set(
    jumpRanges(place, line.text)
      .filter(({ from, to }) => from < to)
      .map(({ from, to }) => MARK.range(line.from + from, line.from + to)),
    true,
  )
}

export const hitMarks = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, transaction) {
    const asked = transaction.effects.filter((effect) => effect.is(markHit)).at(-1)
    return asked ? marksOf(transaction.state, asked.value) : marks.map(transaction.changes)
  },
  provide: (field) => EditorView.decorations.from(field),
})
