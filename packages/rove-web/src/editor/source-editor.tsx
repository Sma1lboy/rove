import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  redo,
  redoDepth,
  undo,
  undoDepth,
} from "@codemirror/commands"
import { highlightSelectionMatches, openSearchPanel, searchKeymap } from "@codemirror/search"
import { Compartment, EditorState, type Extension, Prec } from "@codemirror/state"
import { EditorView, keymap, lineNumbers as numbers } from "@codemirror/view"
import { useEffect, useMemo, useRef, useState } from "react"
import { createPortal, flushSync } from "react-dom"
import { type FileJump, type FilePlace, jumpRanges, jumpWaits, takeJump } from "../browser/file-jump.ts"
import { t, useLocale } from "../i18n/index.ts"
import { isTouch } from "../keys/key-hints.ts"
import { isNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import { passageHosts } from "../transcript/quote-selection.tsx"
import { EDITOR_HOST } from "../ui/controls/editor.ts"
import { codeBubble } from "./code/code-bubble.ts"
import { codeColours } from "./code/code-colours.ts"
import { codeLook } from "./code/code-look.ts"
import type { SourceTools } from "./editor-tools.tsx"
import { type FindPanel, findPanel } from "./find-panel.ts"
import { hitMarks, markHit } from "./hit-marks.ts"
import { type KeptPlace, keepPlace } from "./kept-place.ts"
import { endingFor, keepUndo, startState } from "./kept-undo.ts"
import { languageFor } from "./language.ts"
import { rawText } from "./line-endings.ts"
import { outsideEdit } from "./outside-change.ts"
import { markPassages, passageMarks } from "./passage-marks.ts"
import type { Passage } from "./passage.ts"
import { SourceFind } from "./source-find.tsx"
import type { TextDoc } from "./text-doc.ts"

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
  ".cm-hit": { backgroundColor: "color-mix(in oklab, var(--primary) 25%, transparent)", borderRadius: "2px" },
  ".cm-selectionMatch": { backgroundColor: "var(--hover)" },
  ".cm-panels": { backgroundColor: "var(--surface)", color: "var(--ink)" },
  ".cm-panels.cm-panels-top": { borderBottom: "1px solid var(--line)" },
  ".cm-panels.cm-panels-bottom": { borderTop: "1px solid var(--line)" },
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

const stillness = (still: boolean): Extension =>
  still
    ? [
        EditorView.editable.of(false),
        EditorView.editorAttributes.of({ class: "cm-still" }),
        Prec.highest(EditorState.readOnly.of(true)),
      ]
    : []

const phrases = () =>
  EditorState.phrases.of({
    close: t("dialog.close"),
    "Go to line": t("editor.goToLine"),
    go: t("editor.go"),
    "current match": t("editor.currentMatch"),
    "on line": t("editor.onLine"),
    "replaced match on line $": t("editor.replacedOne"),
    "replaced $ matches": t("editor.replacedMany"),
  })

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

function showPlace(view: EditorView, place: FilePlace): void {
  const line = view.state.doc.line(Math.max(1, Math.min(place.line, view.state.doc.lines)))
  const at = line.from + (jumpRanges(place, line.text)[0]?.from ?? 0)
  view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: "center" }) })
  view.focus()
}

export function SourceEditor(props: {
  doc: TextDoc
  label: string
  lineNumbers?: boolean
  readOnly?: boolean
  jump?: FileJump
  mark?: FileJump
  quoteKey?: string
  placeKey?: string | undefined
  onQuote?: (passage: Passage) => void
  onNote?: (passage: Passage) => void
  marks?: readonly Passage[]
  goTo?: Passage | null
  onTools?: (tools: SourceTools | null) => void
  bubble?: HTMLElement
  still?: boolean
}) {
  const {
    doc,
    label,
    lineNumbers = false,
    readOnly = false,
    jump,
    mark,
    quoteKey,
    placeKey,
    marks,
    goTo,
    bubble,
    still = false,
  } = props
  const locale = useLocale()
  const { outside } = useStore(doc.state)
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<EditorView | null>(null)
  const place = useRef<KeptPlace | null>(null)
  const writable = useRef<Compartment | null>(null)
  const quote = useRef(props.onQuote)
  quote.current = props.onQuote
  const note = useRef(props.onNote)
  note.current = props.onNote
  const tell = useRef(props.onTools)
  tell.current = props.onTools
  const [find, setFind] = useState<FindPanel | null>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: typing keeps the line ending, only a replacement can change it
  const ending = useMemo(() => endingFor(doc.slot, doc.state.get().text), [doc, outside])

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new locale rebuilds the editor for its search labels
  useEffect(() => {
    const parent = host.current
    if (!parent) return
    const language = new Compartment()
    writable.current = new Compartment()
    const spoken = languageFor(doc.source.name)
    const later = spoken instanceof Promise ? spoken : null
    const say = ({ state }: EditorView) =>
      tell.current?.({
        canUndo: undoDepth(state) > 0,
        canRedo: redoDepth(state) > 0,
        undo: () => undo(view),
        redo: () => redo(view),
        find: () => openSearchPanel(view),
      })
    const view = new EditorView({
      parent,
      state: startState(readOnly ? null : doc.slot, doc.state.get().text, ending, [
        EditorState.readOnly.of(readOnly),
        writable.current.of(stillness(still)),
        EditorView.clipboardInputFilter.of((text) => text.replace(/\r\n?|\n/g, ending)),
        phrases(),
        history(),
        findPanel(
          () => !isNarrow(),
          (panel) => flushSync(() => setFind(panel)),
        ),
        highlightSelectionMatches(),
        lineNumbers ? numbers() : [],
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ "aria-label": label }),
        language.of(later ? [] : (spoken as Extension)),
        codeColours,
        bubble ? [codeLook(), codeBubble(bubble)] : [],
        LOOK,
        passageMarks,
        hitMarks,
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
          if (!update.docChanged) return
          doc.edit(rawText(update.state))
          const was = update.startState
          if (!undoDepth(was) !== !undoDepth(update.state) || !redoDepth(was) !== !redoDepth(update.state))
            say(update.view)
        }),
      ]),
    })
    editor.current = view
    say(view)
    const release = keepCaretShown(view, parent)
    place.current = placeKey ? keepPlace(view, placeKey, jumpWaits(jump)) : null
    later?.then(
      (loaded) => editor.current === view && view.dispatch({ effects: language.reconfigure(loaded) }),
      () => {},
    )
    return () => {
      release()
      place.current?.release()
      editor.current = null
      tell.current?.(null)
      if (!readOnly) keepUndo(doc.slot, view.state)
      setFind(null)
      view.destroy()
    }
  }, [doc, ending, label, lineNumbers, readOnly, locale, placeKey, bubble])

  useEffect(() => {
    const view = editor.current
    if (!view || !writable.current) return
    if (still) view.contentDOM.blur()
    view.dispatch({ effects: writable.current.reconfigure(stillness(still)) })
  }, [still])

  // biome-ignore lint/correctness/useExhaustiveDependencies: `outside` counts the replacements that did not come from this editor
  useEffect(() => {
    const view = editor.current
    const change = view && outsideEdit(view.state, doc.state.get().text)
    if (change) view.dispatch(change)
  }, [doc, outside])

  // biome-ignore lint/correctness/useExhaustiveDependencies: a rebuilt editor has to be marked again
  useEffect(() => {
    if (marks) editor.current?.dispatch({ effects: markPassages.of(marks) })
  }, [marks, doc, ending, label, lineNumbers, readOnly, locale, bubble])

  // biome-ignore lint/correctness/useExhaustiveDependencies: a rebuilt editor has to be marked again
  useEffect(() => {
    editor.current?.dispatch({ effects: markHit.of(mark) })
  }, [mark, doc, ending, label, lineNumbers, readOnly, locale, bubble])

  useEffect(() => {
    if (!editor.current || !jumpWaits(jump)) return
    takeJump(jump)
    place.current?.letGo()
    showPlace(editor.current, jump)
  }, [jump])
  useEffect(() => {
    if (editor.current && goTo) showPlace(editor.current, { line: goTo.from })
  }, [goTo])

  useEffect(() => {
    const el = host.current
    if (!el || !quoteKey) return
    passageHosts.set(el, {
      ownsSelection: true,
      ...(bubble && !isTouch() ? { floats: () => false } : {}),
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
  }, [quoteKey, bubble])

  return (
    <>
      <div ref={host} className={EDITOR_HOST} data-quote-to={quoteKey} data-text-editor="" />
      {find && createPortal(<SourceFind panel={find} folds={bubble !== undefined} />, find.dom)}
    </>
  )
}
