import { HighlightStyle, syntaxTree } from "@codemirror/language"
import { Prec, RangeSetBuilder } from "@codemirror/state"
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view"
import { highlightTree, tags } from "@lezer/highlight"

export const MOST_COLOURED = 5000

const INK = HighlightStyle.define([
  { tag: [tags.heading, tags.strong], fontWeight: "600" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strikethrough, textDecoration: "line-through" },
  { tag: [tags.link, tags.url], color: "var(--primary)" },
  { tag: [tags.processingInstruction, tags.comment, tags.meta], color: "var(--syntax-comment)" },
  { tag: [tags.monospace, tags.string], color: "var(--syntax-string)" },
  { tag: [tags.attributeName, tags.propertyName], color: "var(--syntax-function)" },
  { tag: [tags.keyword, tags.tagName], color: "var(--syntax-keyword)" },
  { tag: [tags.number, tags.bool], color: "var(--syntax-number)" },
  { tag: tags.function(tags.variableName), color: "var(--syntax-function)" },
  { tag: [tags.typeName, tags.className], color: "var(--syntax-type)" },
  { tag: tags.operator, color: "var(--syntax-operator)" },
])

const marks = new Map<string, Decoration>()

function markOf(look: string): Decoration {
  const made = marks.get(look) ?? Decoration.mark({ class: look })
  marks.set(look, made)
  return made
}

function coloured(view: EditorView): DecorationSet {
  const found = new RangeSetBuilder<Decoration>()
  const tree = syntaxTree(view.state)
  const colour = (from: number, to: number) =>
    from < to && highlightTree(tree, INK, (start, end, look) => found.add(start, end, markOf(look)), from, to)
  for (const { from, to } of view.visibleRanges) {
    let plain = from
    for (let at = from; at <= to; ) {
      const line = view.state.doc.lineAt(at)
      if (line.length > MOST_COLOURED) {
        colour(plain, Math.min(line.from, to))
        plain = line.to
      }
      at = line.to + 1
    }
    colour(plain, to)
  }
  return found.finish()
}

const colours = ViewPlugin.fromClass(
  class {
    now: DecorationSet
    tree: ReturnType<typeof syntaxTree>
    constructor(view: EditorView) {
      this.now = coloured(view)
      this.tree = syntaxTree(view.state)
    }
    update(update: ViewUpdate) {
      const tree = syntaxTree(update.state)
      if (tree === this.tree && !update.docChanged && !update.viewportChanged) return
      if (tree.length < update.view.viewport.to && update.docChanged) this.now = this.now.map(update.changes)
      else this.now = coloured(update.view)
      this.tree = tree
    }
  },
  { decorations: (plugin) => plugin.now },
)

export const codeColours = [Prec.high(colours), INK.module ? EditorView.styleModule.of(INK.module) : []]
