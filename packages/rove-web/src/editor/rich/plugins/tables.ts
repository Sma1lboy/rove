import type { Editor } from "@tiptap/core"
import type { Node as PmNode } from "@tiptap/pm/model"
import { type EditorState, Plugin, TextSelection, type Transaction } from "@tiptap/pm/state"
import { nextCell, selectionCell } from "@tiptap/pm/tables"

export type Align = "left" | "center" | "right" | null

function tidy(state: EditorState): Transaction | null {
  const { tr, schema } = state
  const { tableHeader, tableCell } = schema.nodes
  state.doc.descendants((table, pos) => {
    if (table.type.name !== "table") return !table.isTextblock
    const aligns = Array.from(
      { length: table.firstChild?.childCount ?? 0 },
      (_, x) => table.firstChild?.child(x).attrs.align,
    )
    table.forEach((row, rowAt, y) => {
      row.forEach((cell, cellAt, x) => {
        const type = y === 0 ? tableHeader : tableCell
        const align = aligns[x] ?? null
        if (cell.type !== type || cell.attrs.align !== align)
          tr.setNodeMarkup(pos + 1 + rowAt + 1 + cellAt, type, { ...cell.attrs, align })
      })
    })
    return false
  })
  return tr.docChanged ? tr : null
}

export const tidyTables = (): Plugin =>
  new Plugin({
    appendTransaction: (trs, _, state) => (trs.some((tr) => tr.docChanged) ? tidy(state) : null),
  })

export function alignColumn(editor: Editor, align: Align): void {
  const { state, view } = editor
  const cell = selectionCell(state)
  const table = cell.node(-1)
  const at = cell.start(-1) + 1
  let head = at
  for (let x = 0; x < cell.index(); x++) head += (table.firstChild as PmNode).child(x).nodeSize
  const node = state.doc.nodeAt(head)
  if (node) view.dispatch(state.tr.setNodeMarkup(head, undefined, { ...node.attrs, align }))
  view.focus()
}

export function cellBelow(editor: Editor): boolean {
  if (!editor.isActive("table") || editor.view.composing) return false
  const go = () => {
    const next = nextCell(selectionCell(editor.state), "vert", 1)
    if (!next) return false
    const { tr, doc } = editor.state
    editor.view.dispatch(tr.setSelection(TextSelection.near(doc.resolve(next.pos + 1))).scrollIntoView())
    return true
  }
  return go() || (editor.commands.addRowAfter() && go())
}
