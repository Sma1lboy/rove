import type { Node as PmNode } from "@tiptap/pm/model"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view"
import { languageOf } from "../../../diff/diff-syntax.ts"
import { requireChunk } from "../../../lib/chunk-load.ts"
import { SYNTAX_INK } from "../../../ui/review/diff-row.ts"

type Highlight = typeof import("../../../diff/diff-syntax-prism.ts")["highlightLines"]

const MOST = 60_000
const NAMES =
  "typescript javascript python rust kotlin markdown csharp ruby docker bash json yaml sql css html go java swift"
const known = new Set(NAMES.split(" "))
const key = new PluginKey<Coloured>("rich-colour")

interface Coloured {
  readonly blocks: readonly PmNode[]
  readonly set: DecorationSet
}

const grammarOf = (language: string | null): string | null => {
  const name = (language ?? "").toLowerCase()
  if (name === "html") return "markup"
  return languageOf(`x.${name}`) ?? (known.has(name) ? name : null)
}

function blocksOf(doc: PmNode): { node: PmNode; pos: number }[] {
  const out: { node: PmNode; pos: number }[] = []
  doc.descendants((node, pos) => {
    if (node.type.name === "codeBlock") out.push({ node, pos })
    return !node.isTextblock
  })
  return out
}

function paint(doc: PmNode, highlight: Highlight | null): Coloured {
  const blocks = blocksOf(doc)
  const marks = blocks.flatMap(({ node, pos }) => {
    const grammar = grammarOf(node.attrs.language)
    if (!highlight || !grammar || node.content.size > MOST) return []
    const lines = node.textContent.split("\n")
    let at = pos + 1
    return highlight(grammar, lines).flatMap((spans, i) => {
      const start = at
      at += (lines[i]?.length ?? 0) + 1
      return spans.map((span) =>
        Decoration.inline(start + span.from, start + span.to, { class: SYNTAX_INK[span.kind] }),
      )
    })
  })
  return { blocks: blocks.map((one) => one.node), set: DecorationSet.create(doc, marks) }
}

export function colourPlugin(): Plugin<Coloured> {
  let highlight: Highlight | null = null
  let asked = false
  const load = (view: EditorView) => {
    if (asked || blocksOf(view.state.doc).length === 0) return
    asked = true
    void requireChunk(import("../../../diff/diff-syntax-prism.ts")).then((loaded) => {
      highlight = loaded.highlightLines
      if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(key, true).setMeta("addToHistory", false))
    })
  }
  return new Plugin<Coloured>({
    key,
    state: {
      init: (_, { doc }) => paint(doc, highlight),
      apply(tr, value) {
        if (tr.getMeta(key)) return paint(tr.doc, highlight)
        if (!tr.docChanged) return value
        const now = blocksOf(tr.doc)
        const same = now.length === value.blocks.length && now.every((one, i) => one.node === value.blocks[i])
        return same ? { ...value, set: value.set.map(tr.mapping, tr.doc) } : paint(tr.doc, highlight)
      },
    },
    props: { decorations: (state) => key.getState(state)?.set },
    view: (view) => {
      load(view)
      return { update: load }
    },
  })
}
