import { closeHistory } from "@tiptap/pm/history"
import { type Node as PmNode, type ResolvedPos, Slice } from "@tiptap/pm/model"
import { type EditorState, Selection, type Transaction } from "@tiptap/pm/state"

export interface Spot {
  readonly pos: number
  readonly nest?: boolean
}

export const isItem = (node: PmNode | null | undefined): boolean => node?.type.name === "listItem"
const isList = (node: PmNode | null | undefined): boolean => /List$/.test(node?.type.name ?? "")

export function whole(doc: PmNode, from: number): readonly [number, number] {
  let $at: ResolvedPos = doc.resolve(from)
  let size = doc.nodeAt(from)?.nodeSize ?? 0
  while ($at.depth > 0 && $at.parent.childCount === 1) {
    size = $at.parent.nodeSize
    $at = doc.resolve($at.before())
  }
  return [$at.pos, $at.pos + size]
}

function laid(doc: PmNode, from: number, { pos, nest }: Spot): { at: number; node: PmNode } | null {
  const node = doc.nodeAt(from)
  if (!node) return null
  const list = doc.resolve(from).parent
  const alone = () => list.type.create(list.type.name === "orderedList" ? { start: 1 } : null, node)
  if (nest) {
    const under = doc.nodeAt(pos)
    if (!isItem(node) || !isItem(under) || !under) return null
    const end = pos + under.nodeSize - 1
    return isList(under.lastChild) ? { at: end - 1, node } : { at: end, node: alone() }
  }
  const { parent } = doc.resolve(pos)
  if (isItem(node)) return { at: pos, node: isList(parent) ? node : alone() }
  return isList(parent) ? null : { at: pos, node }
}

export function moveBlock(state: EditorState, from: number, spot: Spot): Transaction | null {
  const { doc, selection } = state
  const node = doc.nodeAt(from)
  const to = laid(doc, from, spot)
  if (!node || !to) return null
  const [start, end] = isItem(node) ? whole(doc, from) : [from, from + node.nodeSize]
  if (to.at >= start && to.at <= end) return null
  const $to = doc.resolve(to.at)
  if (!$to.parent.canReplaceWith($to.index(), $to.index(), to.node.type)) return null
  const tr = closeHistory(state.tr)
  tr.delete(start, end)
  const at = tr.mapping.map(to.at)
  tr.insert(at, to.node)
  const inside = selection.from > from && selection.to < from + node.nodeSize ? selection.from - from : 1
  const shift = to.node === node ? 0 : 1
  return tr.setSelection(Selection.near(tr.doc.resolve(Math.min(at + shift + inside, tr.doc.content.size))))
}

export function removeBlock(state: EditorState, from: number): Transaction | null {
  const node = state.doc.nodeAt(from)
  if (!node) return null
  const [start, end] = isItem(node) ? whole(state.doc, from) : [from, from + node.nodeSize]
  const tr = closeHistory(state.tr)
  if (start === 0 && end === state.doc.content.size)
    return tr.replaceWith(start, end, state.schema.nodes.paragraph?.create() as PmNode)
  tr.delete(start, end)
  return tr.setSelection(Selection.near(tr.doc.resolve(Math.min(start, tr.doc.content.size))))
}

export function duplicateBlock(state: EditorState, from: number): Transaction | null {
  const node = state.doc.nodeAt(from)
  if (!node) return null
  const at = from + node.nodeSize
  const tr = closeHistory(state.tr).insert(at, node)
  return tr.setSelection(Selection.near(tr.doc.resolve(at + 1)))
}

export const stepped = (doc: PmNode, from: number, step: 1 | -1): Spot | null => {
  const $at = doc.resolve(from)
  const at = $at.index() + step
  if (at < 0 || at >= $at.parent.childCount) return null
  return { pos: step < 0 ? from - $at.parent.child(at).nodeSize : $at.posAtIndex(at + 1) }
}

export const sliceOf = (doc: PmNode, from: number): Slice => {
  const node = doc.nodeAt(from)
  return node ? doc.slice(from, from + node.nodeSize) : Slice.empty
}
