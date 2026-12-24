import type { Editor } from "@tiptap/core"
import type { Node as PmNode } from "@tiptap/pm/model"
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import { RICH_FOUND, RICH_FOUND_HERE } from "../../../ui/controls/rich-text.ts"
import { scrollToPos } from "./offscreen.ts"

interface Hit {
  readonly from: number
  readonly to: number
}

export interface Found {
  readonly query: string
  readonly hits: readonly Hit[]
  readonly at: number
}

const key = new PluginKey<Found>("rich-find")
const NONE: Found = { query: "", hits: [], at: 0 }

const folded = (text: string): string => {
  const lower = text.toLowerCase()
  return lower.length === text.length ? lower : text
}

export function hitsIn(doc: PmNode, query: string): Hit[] {
  const want = folded(query)
  const out: Hit[] = []
  if (!want) return out
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    const text = folded(
      node.textBetween(0, node.content.size, undefined, (leaf) => (leaf.type.name === "softBreak" ? " " : "\uFFFC")),
    )
    for (let i = text.indexOf(want); i >= 0; i = text.indexOf(want, i + want.length))
      out.push({ from: pos + 1 + i, to: pos + 1 + i + want.length })
    return false
  })
  return out
}

export const findPlugin = (): Plugin<Found> =>
  new Plugin<Found>({
    key,
    state: {
      init: () => NONE,
      apply(tr, value) {
        const set = tr.getMeta(key) as Partial<Found> | undefined
        if (!set && !(tr.docChanged && value.query)) return value
        const next = { ...value, ...set }
        const hits = set?.hits ?? hitsIn(tr.doc, next.query)
        return { ...next, hits, at: Math.max(0, Math.min(next.at, hits.length - 1)) }
      },
    },
    props: {
      decorations(state) {
        const { hits, at } = key.getState(state) ?? NONE
        if (hits.length === 0) return null
        return DecorationSet.create(
          state.doc,
          hits.map((hit, i) => Decoration.inline(hit.from, hit.to, { class: i === at ? RICH_FOUND_HERE : RICH_FOUND })),
        )
      },
    },
  })

export const foundIn = (editor: Editor): Found => key.getState(editor.state) ?? NONE

function show(editor: Editor): void {
  const { hits, at } = foundIn(editor)
  const hit = hits[at]
  if (hit) scrollToPos(editor.view, hit.from, "center")
}

export function find(editor: Editor, query: string): void {
  const hits = hitsIn(editor.state.doc, query)
  const { from } = editor.state.selection
  const next = hits.findIndex((hit) => hit.from >= from)
  editor.view.dispatch(editor.state.tr.setMeta(key, { query, hits, at: Math.max(0, next) }))
  show(editor)
}

export function findStep(editor: Editor, step: 1 | -1): void {
  const { hits, at } = foundIn(editor)
  if (hits.length === 0) return
  editor.view.dispatch(editor.state.tr.setMeta(key, { at: (at + step + hits.length) % hits.length }))
  show(editor)
}

export function endFind(editor: Editor, select = true): void {
  const { hits, at } = foundIn(editor)
  const hit = hits[at]
  const tr = editor.state.tr.setMeta(key, NONE)
  if (hit && select) tr.setSelection(TextSelection.create(tr.doc, hit.from, hit.to))
  editor.view.dispatch(tr)
  editor.view.focus()
}
