import { Editor } from "@tiptap/core"
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { t, useLocale } from "../../i18n/index.ts"
import { useStore } from "../../store.ts"
import { PathLinksContext } from "../../transcript/markdown/markdown-body.tsx"
import { passageHosts } from "../../transcript/quote-selection.tsx"
import { RICH, RICH_SCROLL, RICH_TEXT } from "../../ui/controls/rich-text.ts"
import { PANEL_BANNER } from "../../ui/shell/panel.ts"
import { SourceEditor } from "../lazy-editor.ts"
import { mixedLineEndings } from "../mixed-endings.ts"
import type { Passage } from "../passage.ts"
import type { TextDoc } from "../text-doc.ts"
import { richExtensions } from "./extensions.ts"
import { linkOpener } from "./link-actions.tsx"
import { sliceMarkdown } from "./plugins/clipboard.ts"
import { markPassages, showPassage } from "./plugins/passages.ts"
import type { SlashKeys } from "./plugins/slash.ts"
import { RichSync } from "./sync.ts"
import { FindBar } from "./ui/find-bar.tsx"
import { SlashMenu } from "./ui/slash-menu.tsx"
import { Toolbar } from "./ui/toolbar.tsx"

export interface RichEditorProps {
  doc: TextDoc
  label: string
  readOnly?: boolean
  quoteKey?: string
  onQuote?: (passage: Passage) => void
  onNote?: (passage: Passage) => void
  marks?: readonly Passage[]
  goTo?: Passage | null
}

const MOST_CHARS = 1_500_000

const sourceOnly = (text: string): "size" | "lineEndings" | null =>
  text.length > MOST_CHARS ? "size" : mixedLineEndings(text) ? "lineEndings" : null

export function RichEditor(props: RichEditorProps) {
  useLocale()
  const { doc } = props
  const { outside } = useStore(doc.state)
  // biome-ignore lint/correctness/useExhaustiveDependencies: only text that came from outside can need the source view
  const why = useMemo(() => sourceOnly(doc.state.get().text), [doc, outside])
  if (!why) return <Rich {...props} />
  return (
    <div className={RICH}>
      <p className={`${PANEL_BANNER} mx-2 mt-0 mb-1.5`}>{t(`rich.sourceOnly.${why}`)}</p>
      <SourceEditor {...props} />
    </div>
  )
}

function passageIn(editor: Editor, sync: RichSync): Passage | null {
  const { selection, doc } = editor.state
  if (selection.empty) return null
  const { from, to, source } = sync.markdown.passage(doc, selection)
  return { from, to, text: source ?? sliceMarkdown(editor.schema, selection.content()) }
}

function Rich(props: RichEditorProps) {
  const { doc, label, readOnly = false, quoteKey, onQuote, onNote, marks, goTo } = props
  const locale = useLocale()
  const openPath = useContext(PathLinksContext)
  const { outside } = useStore(doc.state)
  const scroller = useRef<HTMLDivElement>(null)
  const [held, setHeld] = useState<{ editor: Editor; sync: RichSync; whole: boolean } | null>(null)
  const whole = held?.whole ? held : null
  const [finding, setFinding] = useState(false)
  const slashKeys = useRef<SlashKeys | null>(null)
  const latest = useRef({ openPath, onQuote, onNote })
  latest.current = { openPath, onQuote, onNote }

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new locale rebuilds the editor for the labels inside it
  useLayoutEffect(() => {
    const element = scroller.current
    if (!element) return
    let leaving = false
    const editor = new Editor({
      element,
      editable: !readOnly,
      injectCSS: false,
      enablePasteRules: false,
      extensions: richExtensions({
        save: () => {
          sync.send()
          void doc.save()
        },
        find: () => setFinding(true),
        slashKeys: () => slashKeys.current,
      }),
      editorProps: {
        attributes: { class: RICH_TEXT, "aria-label": label, "aria-multiline": "true", role: "textbox" },
        handleDOMEvents: {
          keydown: (_, event) => {
            if (event.key === "Tab" && leaving) return true
            if (event.key !== "Shift") leaving = event.key === "Escape" && !event.isComposing
            return false
          },
          click: (_, event) => {
            const link = event.target instanceof Element ? event.target.closest("a[href]") : null
            if (!link || !(event.metaKey || event.ctrlKey || readOnly)) return false
            event.preventDefault()
            linkOpener(editor, link.getAttribute("href") ?? "", latest.current.openPath)?.()
            return true
          },
        },
      },
    })
    const sync = new RichSync(editor, doc, () => scroller.current, true)
    const handIn = () => sync.send(true)
    const flush = () => {
      handIn()
      doc.keepNow()
    }
    doc.editors.add(handIn)
    const hide = () => document.hidden && flush()
    editor.on("blur", () => sync.send())
    window.addEventListener("pagehide", flush)
    document.addEventListener("visibilitychange", hide)
    const show = () => setHeld({ editor, sync, whole: sync.whole })
    const finish = (inUse: boolean) => {
      if (sync.whole) return
      sync.finish(inUse)
      show()
    }
    const early = new AbortController()
    let later: ReturnType<typeof setTimeout> | undefined
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        later = setTimeout(finish, 0, false)
      })
    })
    for (const act of ["pointerdown", "keydown", "beforeinput"])
      element.parentElement?.addEventListener(act, () => finish(true), { capture: true, signal: early.signal })
    show()
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(later)
      early.abort()
      window.removeEventListener("pagehide", flush)
      document.removeEventListener("visibilitychange", hide)
      doc.editors.delete(handIn)
      sync.stop()
      editor.destroy()
      setHeld(null)
      setFinding(false)
    }
  }, [doc, label, readOnly, locale])

  // biome-ignore lint/correctness/useExhaustiveDependencies: `outside` counts the replacements that did not come from this editor
  useEffect(() => void whole?.sync.arrive(), [whole, outside])

  useEffect(() => {
    const el = scroller.current
    if (!el || !held) return
    const { editor } = held
    let height = el.clientHeight
    let frame = 0
    const showCaret = () => {
      if (editor.view.hasFocus()) editor.view.dispatch(editor.state.tr.scrollIntoView())
    }
    const shrunk = new ResizeObserver(() => {
      if (el.clientHeight < height) {
        cancelAnimationFrame(frame)
        frame = requestAnimationFrame(showCaret)
      }
      height = el.clientHeight
    })
    shrunk.observe(el)
    return () => {
      shrunk.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [held])

  useEffect(() => {
    if (whole && marks) markPassages(whole.editor, whole.sync.markdown, marks)
  }, [whole, marks])
  useEffect(() => {
    if (whole && goTo) showPassage(whole.editor, whole.sync.markdown, goTo)
  }, [whole, goTo])

  useEffect(() => {
    const el = scroller.current
    if (!el || !whole || !quoteKey) return
    const { editor, sync } = whole
    const use = (what: "onQuote" | "onNote") => {
      if (!latest.current[what] || editor.state.selection.empty) return null
      return () => {
        sync.send(true)
        const picked = passageIn(editor, sync)
        if (picked) latest.current[what]?.(picked)
      }
    }
    passageHosts.set(el, { ownsSelection: true, pick: () => use("onQuote"), note: () => use("onNote") })
    return () => void passageHosts.delete(el)
  }, [whole, quoteKey])

  return (
    <div className={RICH} data-rich-editor="">
      {held && <Toolbar editor={held.editor} openPath={openPath} onFind={() => setFinding(true)} />}
      {whole && finding && <FindBar editor={whole.editor} onClose={() => setFinding(false)} />}
      <div ref={scroller} className={RICH_SCROLL} data-quote-to={quoteKey} data-text-editor="" />
      {held && <SlashMenu editor={held.editor} keys={slashKeys} />}
    </div>
  )
}
