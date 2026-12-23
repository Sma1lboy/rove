import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands"
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language"
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search"
import { Compartment, EditorState, type Extension, Text, Transaction } from "@codemirror/state"
import { EditorView, keymap, lineNumbers as numbers } from "@codemirror/view"
import { tags } from "@lezer/highlight"
import { useEffect, useMemo, useRef } from "react"
import { type FileJump, jumpWaits, takeJump } from "../browser/file-jump.ts"
import { t, useLocale } from "../i18n/index.ts"
import { useStore } from "../store.ts"
import { passageHosts } from "../transcript/quote-selection.tsx"
import { EDITOR_HOST } from "../ui/controls/editor.ts"
import { languageFor } from "./language.ts"
import { keepEndings, rawText, setCrlf, splitEndings } from "./line-endings.ts"
import { markPassages, passageMarks } from "./passage-marks.ts"
import type { Passage } from "./passage.ts"
import type { TextDoc } from "./text-doc.ts"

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

const LOOK = EditorView.theme({
  "&": { height: "100%", color: "var(--ink)", backgroundColor: "transparent" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--mono)", lineHeight: "1.6", overflow: "auto" },
  ".cm-content": { caretColor: "var(--ink)", padding: "4px 0 40px" },
  ".cm-line": { padding: "0 12px" },
  ".cm-gutters": { backgroundColor: "transparent", color: "var(--subtle-foreground)", border: "none" },
  ".cm-searchMatch": { backgroundColor: "var(--accent-soft)" },
  ".cm-searchMatch-selected": { outline: "1px solid var(--focus)" },
  ".cm-passage": { backgroundColor: "var(--primary-soft)" },
  ".cm-selectionMatch": { backgroundColor: "var(--hover)" },
  ".cm-panels": { backgroundColor: "var(--surface)", color: "var(--ink)" },
  ".cm-panels.cm-panels-top": { borderBottom: "1px solid var(--line)" },
  ".cm-panel.cm-search": {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "6px",
    padding: "6px 28px 6px 12px",
    fontFamily: "inherit",
  },
  ".cm-panel.cm-search br": { display: "none" },
  ".cm-panel.cm-search > :not([name=close])": { margin: "0" },
  ".cm-panel.cm-search label": { display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "var(--fs-meta)" },
  ".cm-panel.cm-search input[type=checkbox]": { margin: "0", accentColor: "var(--primary)" },
  ".cm-textfield": {
    backgroundColor: "var(--inset)",
    color: "var(--ink)",
    border: "1px solid var(--line)",
    borderRadius: "4px",
    fontSize: "var(--fs-meta)",
  },
  ".cm-button": {
    backgroundColor: "var(--inset)",
    backgroundImage: "none",
    color: "var(--ink)",
    border: "1px solid var(--line)",
    borderRadius: "4px",
    fontSize: "var(--fs-meta)",
  },
})

const phrases = () =>
  EditorState.phrases.of({
    Find: t("editor.find"),
    Replace: t("editor.replaceWith"),
    next: t("editor.next"),
    previous: t("editor.previous"),
    all: t("editor.all"),
    "match case": t("editor.matchCase"),
    regexp: t("editor.regexp"),
    "by word": t("editor.byWord"),
    replace: t("editor.replace"),
    "replace all": t("editor.replaceAll"),
    close: t("dialog.close"),
    "Go to line": t("editor.goToLine"),
    go: t("editor.go"),
    "current match": t("editor.currentMatch"),
    "on line": t("editor.onLine"),
    "replaced match on line $": t("editor.replacedOne"),
    "replaced $ matches": t("editor.replacedMany"),
  })

const opened = (text: string, ending: string) => (ending === "\n" ? splitEndings(text) : { text, crlf: [] })

const lineBreak = (text: string): string => (/\r\n/.test(text) && !/(?:^|[^\r])\n/.test(text) ? "\r\n" : "\n")

export function changedSpan(before: string, after: string): { from: number; to: number; insert: string } {
  const most = Math.min(before.length, after.length)
  let from = 0
  while (from < most && before[from] === after[from]) from++
  let tail = 0
  while (tail < most - from && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++
  return { from, to: before.length - tail, insert: after.slice(from, after.length - tail) }
}

function selectedPassage(view: EditorView): Passage | null {
  const { from, to } = view.state.selection.main
  if (from === to) return null
  const first = view.state.doc.lineAt(from)
  const last = view.state.doc.lineAt(to)
  const end = to === last.from && last.number > first.number ? last.number - 1 : last.number
  return { from: first.number, to: end, text: view.state.sliceDoc(from, to) }
}

function keepCaretShown(view: EditorView, host: HTMLElement): () => void {
  let height = host.clientHeight
  const watch = new ResizeObserver(() => {
    const before = height
    height = host.clientHeight
    if (height >= before || height === 0 || !view.hasFocus) return
    const { head } = view.state.selection.main
    const caret = view.coordsAtPos(head)
    const { top } = host.getBoundingClientRect()
    if (caret && caret.bottom > top && caret.top < top + before)
      view.dispatch({ effects: EditorView.scrollIntoView(head) })
  })
  watch.observe(host)
  return () => watch.disconnect()
}

function showLine(view: EditorView, line: number): void {
  const at = view.state.doc.line(Math.max(1, Math.min(line, view.state.doc.lines))).from
  view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: "center" }) })
  view.focus()
}

export function SourceEditor(props: {
  doc: TextDoc
  label: string
  lineNumbers?: boolean
  readOnly?: boolean
  jump?: FileJump
  quoteKey?: string
  onQuote?: (passage: Passage) => void
  onNote?: (passage: Passage) => void
  marks?: readonly Passage[]
  goTo?: Passage | null
}) {
  const { doc, label, lineNumbers = false, readOnly = false, jump, quoteKey, marks, goTo } = props
  const locale = useLocale()
  const { outside } = useStore(doc.state)
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<EditorView | null>(null)
  const quote = useRef(props.onQuote)
  quote.current = props.onQuote
  const note = useRef(props.onNote)
  note.current = props.onNote
  // biome-ignore lint/correctness/useExhaustiveDependencies: typing keeps the line ending, only a replacement can change it
  const ending = useMemo(() => lineBreak(doc.state.get().text), [doc, outside])

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new locale rebuilds the editor for its search labels
  useEffect(() => {
    const parent = host.current
    if (!parent) return
    const language = new Compartment()
    const spoken = languageFor(doc.source.name)
    const later = spoken instanceof Promise ? spoken : null
    const { text, crlf } = opened(doc.state.get().text, ending)
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: text,
        extensions: [
          EditorState.lineSeparator.of(ending),
          EditorState.readOnly.of(readOnly),
          EditorView.clipboardInputFilter.of((text) => text.replace(/\r\n?|\n/g, ending)),
          phrases(),
          history(),
          keepEndings(crlf),
          search({ top: true }),
          highlightSelectionMatches(),
          lineNumbers ? numbers() : [],
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ "aria-label": label }),
          language.of(later ? [] : (spoken as Extension)),
          syntaxHighlighting(INK),
          LOOK,
          passageMarks,
          keymap.of([
            {
              key: "Mod-s",
              preventDefault: true,
              run: () => {
                void doc.save()
                return true
              },
            },
            ...searchKeymap,
            ...historyKeymap,
            ...defaultKeymap,
            indentWithTab,
          ]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) doc.edit(rawText(update.state))
          }),
        ],
      }),
    })
    editor.current = view
    const release = keepCaretShown(view, parent)
    later?.then(
      (loaded) => editor.current === view && view.dispatch({ effects: language.reconfigure(loaded) }),
      () => {},
    )
    return () => {
      release()
      editor.current = null
      view.destroy()
    }
  }, [doc, ending, label, lineNumbers, readOnly, locale])

  // biome-ignore lint/correctness/useExhaustiveDependencies: `outside` counts the replacements that did not come from this editor
  useEffect(() => {
    const view = editor.current
    const next = doc.state.get().text
    if (!view || rawText(view.state) === next) return
    const { text, crlf } = opened(next, ending)
    const before = view.state.doc.toString()
    const after = view.state.toText(text).toString()
    const { from, to, insert } = changedSpan(before, after)
    view.dispatch({
      changes: { from, to, insert: Text.of(insert.split("\n")) },
      effects: setCrlf.of(crlf),
      annotations: Transaction.addToHistory.of(false),
    })
  }, [doc, outside])

  // biome-ignore lint/correctness/useExhaustiveDependencies: a rebuilt editor has to be marked again
  useEffect(() => {
    if (marks) editor.current?.dispatch({ effects: markPassages.of(marks) })
  }, [marks, doc, ending, label, lineNumbers, readOnly, locale])

  useEffect(() => {
    if (!editor.current || !jumpWaits(jump)) return
    takeJump(jump)
    showLine(editor.current, jump.line)
  }, [jump])
  useEffect(() => {
    if (editor.current && goTo) showLine(editor.current, goTo.from)
  }, [goTo])

  useEffect(() => {
    const el = host.current
    if (!el || !quoteKey) return
    passageHosts.set(el, {
      ownsSelection: true,
      pick: () => {
        const picked = editor.current && selectedPassage(editor.current)
        return picked ? () => quote.current?.(picked) : null
      },
      note: () => {
        const picked = note.current && editor.current && selectedPassage(editor.current)
        return picked ? () => note.current?.(picked) : null
      },
    })
    return () => void passageHosts.delete(el)
  }, [quoteKey])

  return <div ref={host} className={EDITOR_HOST} data-quote-to={quoteKey} data-text-editor="" />
}
