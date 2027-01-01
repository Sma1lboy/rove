import {
  bracketMatching,
  codeFolding,
  foldEffect,
  foldGutter,
  foldKeymap,
  foldable,
  foldedRanges,
  indentOnInput,
  unfoldEffect,
} from "@codemirror/language"
import { EditorState, type Extension, Prec, RangeSetBuilder, countColumn } from "@codemirror/state"
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view"
import { isTouch } from "../../keys/key-hints.ts"
import { isNarrow } from "../../shell/layout.ts"

const WORD = Decoration.mark({ class: "cm-whole" })
const WORD_BREAK = Decoration.mark({ class: "cm-whole cm-break" })
const BREAK = Decoration.mark({ class: "cm-break" })
const PARTS = /[\w$#@.%]*(?:-+[\w$#@.%]+)+(?:[;,](?=\S))?|[;,{}&|](?=\S)/g
const MOST_WORD = 40
const LONG = 24
const MINIFIED = 2000
const MOST_LEAD = 200
const HANG = 2
const MOST_HANG = 24

function wrapped(view: EditorView): { lines: DecorationSet; parts: DecorationSet } {
  const lines = new RangeSetBuilder<Decoration>()
  const parts = new RangeSetBuilder<Decoration>()
  for (const { from, to } of view.visibleRanges) {
    for (let at = from; at <= to; ) {
      const line = view.state.doc.lineAt(at)
      const indent = countColumn(
        /^\s*/.exec(view.state.sliceDoc(line.from, Math.min(line.to, line.from + MOST_LEAD)))?.[0] ?? "",
        view.state.tabSize,
      )
      const hang = Math.min(indent, MOST_HANG) + HANG
      if (line.from >= from)
        lines.add(
          line.from,
          line.from,
          Decoration.line({ attributes: { style: `padding-left:calc(14px + ${hang}ch);text-indent:-${hang}ch` } }),
        )
      if (line.length > LONG && line.length <= MINIFIED) {
        const start = Math.max(from, line.from)
        const text = view.state.sliceDoc(start, Math.min(to, line.to))
        for (const hit of text.matchAll(PARTS)) {
          const word = hit[0].length > 1
          if (hit[0].length <= MOST_WORD)
            parts.add(
              start + hit.index,
              start + hit.index + hit[0].length,
              !word ? BREAK : /[;,]$/.test(hit[0]) ? WORD_BREAK : WORD,
            )
        }
      }
      at = line.to + 1
    }
  }
  return { lines: lines.finish(), parts: parts.finish() }
}

const wrapping = ViewPlugin.fromClass(
  class {
    now: ReturnType<typeof wrapped>
    constructor(view: EditorView) {
      this.now = wrapped(view)
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged) this.now = wrapped(update.view)
    }
  },
  {
    provide: (plugin) => [
      EditorView.decorations.of((view) => view.plugin(plugin)?.now.lines ?? Decoration.none),
      Prec.lowest(EditorView.decorations.of((view) => view.plugin(plugin)?.now.parts ?? Decoration.none)),
    ],
  },
)

function foldAt(view: EditorView, { from, to }: { from: number; to: number }): boolean {
  let folded: { from: number; to: number } | null = null
  foldedRanges(view.state).between(from, to, (start, end) => {
    folded = { from: start, to: end }
    return false
  })
  const range = folded ?? foldable(view.state, from, to)
  if (!range) return false
  view.dispatch({ effects: (folded ? unfoldEffect : foldEffect).of(range) })
  return true
}

const LOOK = EditorView.theme({
  ".cm-scroller": { lineHeight: "round(1.7em, 1px)" },
  ".cm-content": { padding: "var(--code-top, 54px) 0 96px" },
  ".cm-line": { padding: "0 16px 0 14px" },
  ".cm-whole": { whiteSpace: "nowrap" },
  ".cm-break::after": { content: '"\\200b"' },
  ".cm-gutters": { paddingLeft: "8px", userSelect: "none" },
  ".cm-lineNumbers .cm-gutterElement": { minWidth: "28px", padding: "0 2px 0 4px", fontVariantNumeric: "tabular-nums" },
  ".cm-activeLine": { backgroundColor: "color-mix(in oklab, var(--ink) 4%, transparent)" },
  "&.cm-still .cm-activeLine": { backgroundColor: "transparent" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--ink)" },
  "&.cm-still .cm-activeLineGutter": { color: "inherit" },
  ".cm-foldGutter .cm-gutterElement": {
    width: "14px",
    textAlign: "center",
    cursor: "pointer",
    opacity: "0",
    transition: "opacity 120ms",
  },
  ".cm-gutters:hover .cm-foldGutter .cm-gutterElement, .cm-foldGutter .cm-gutterElement:has([data-folded])": {
    opacity: "1",
  },
  "@media (pointer: coarse)": { ".cm-foldGutter .cm-gutterElement": { opacity: "0.6" } },
  ".cm-foldPlaceholder": {
    backgroundColor: "var(--inset)",
    border: "none",
    borderRadius: "4px",
    color: "var(--muted-foreground)",
    margin: "0 2px",
    padding: "0 6px",
  },
  "&.cm-focused .cm-matchingBracket": {
    backgroundColor: "color-mix(in oklab, var(--ink) 12%, transparent)",
    borderRadius: "2px",
  },
  "&.cm-focused .cm-nonmatchingBracket": { backgroundColor: "transparent", color: "var(--error)" },
  ".cm-cursor": { borderLeft: "1.5px solid var(--ink)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground": {
    backgroundColor: "var(--doc-selection)",
  },
  ".cm-content ::selection": { backgroundColor: "var(--doc-selection)" },
  ".cm-panels": { zIndex: "4" },
  ".cm-panels.cm-panels-top": {
    position: "absolute",
    inset: "46px 6px auto auto",
    width: "min(360px, calc(100% - 12px))",
    border: "var(--hairline) solid var(--doc-edge)",
    borderRadius: "10px",
    backgroundColor: "var(--doc-control)",
  },
  ".cm-tooltip": { border: "none", backgroundColor: "transparent", zIndex: "4" },
})

export const codeLook = (): Extension => [
  lineNumbers(isTouch() ? { domEventHandlers: { click: foldAt } } : {}),
  foldGutter({
    markerDOM: (open) => {
      const mark = document.createElement("span")
      mark.textContent = open ? "⌄" : "›"
      if (!open) mark.dataset.folded = ""
      return mark
    },
  }),
  codeFolding(),
  highlightActiveLine(),
  highlightActiveLineGutter(),
  bracketMatching(),
  indentOnInput(),
  EditorState.allowMultipleSelections.of(true),
  isTouch() ? [] : drawSelection(),
  EditorView.scrollMargins.of(() => (isNarrow() ? { top: 8, bottom: 72 } : { top: 54, bottom: 24 })),
  wrapping,
  keymap.of(foldKeymap),
  LOOK,
]
