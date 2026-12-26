import { Editor } from "@tiptap/core"
import { type ReactNode, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { t, useLocale } from "../../i18n/index.ts"
import { isTouch } from "../../keys/key-hints.ts"
import { useNarrow } from "../../shell/layout.ts"
import { useStore } from "../../store.ts"
import { PathLinksContext } from "../../transcript/markdown/markdown-body.tsx"
import { passageHosts } from "../../transcript/quote-selection.tsx"
import type { MenuItem } from "../../ui.ts"
import { DocTop } from "../../ui/controls/doc-bar.tsx"
import { DOC_BELOW } from "../../ui/controls/doc-paper.ts"
import { RICH, RICH_SCROLL, RICH_TEXT } from "../../ui/controls/rich-text.ts"
import { PANEL_BANNER } from "../../ui/shell/panel.ts"
import { afterFirstPaint } from "../beginning.ts"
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
import { BlockHandle } from "./ui/block-handle.tsx"
import { FindBar } from "./ui/find-bar.tsx"
import { SelectionBar } from "./ui/selection-bar.tsx"
import { SlashMenu } from "./ui/slash-menu.tsx"
import { PhoneBar, TopTools, pageItems } from "./ui/toolbar.tsx"

export interface RichEditorProps {
  doc: TextDoc
  label: string
  readOnly?: boolean
  quoteKey?: string
  onQuote?: (passage: Passage) => void
  onNote?: (passage: Passage) => void
  marks?: readonly Passage[]
  goTo?: Passage | null
  lead?: (items: () => MenuItem[]) => ReactNode
  trail?: ReactNode
}

const MOST_CHARS = 1_500_000

const sourceOnly = (text: string): "size" | "lineEndings" | null =>
  text.length > MOST_CHARS ? "size" : mixedLineEndings(text) ? "lineEndings" : null

export function RichEditor(props: RichEditorProps) {
  useLocale()
  const { doc, lead, trail } = props
  const { outside } = useStore(doc.state)
  // biome-ignore lint/correctness/useExhaustiveDependencies: only text that came from outside can need the source view
  const why = useMemo(() => sourceOnly(doc.state.get().text), [doc, outside])
  if (!why) return <Rich {...props} />
  return (
    <div className={lead ? DOC_BELOW : RICH}>
      {lead && <DocTop trail={trail}>{lead(() => [])}</DocTop>}
      <p className={`${PANEL_BANNER} mx-2 mt-0 mb-2`}>{t(`rich.sourceOnly.${why}`)}</p>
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

function taking(editor: Editor, sync: RichSync, to: () => ((passage: Passage) => void) | undefined) {
  if (!to() || editor.state.selection.empty) return null
  return () => {
    sync.send(true)
    const picked = passageIn(editor, sync)
    if (picked) to()?.(picked)
  }
}

function Rich(props: RichEditorProps) {
  const { doc, label, readOnly = false, quoteKey, onQuote, onNote, marks, goTo, lead, trail } = props
  const narrow = useNarrow()
  const low = narrow || isTouch()
  const locale = useLocale()
  const openPath = useContext(PathLinksContext)
  const { outside } = useStore(doc.state)
  const scroller = useRef<HTMLDivElement>(null)
  const [held, setHeld] = useState<{ editor: Editor; sync: RichSync; whole: boolean } | null>(null)
  const whole = held?.whole ? held : null
  const [bar] = useState(() => document.createElement("div"))
  const [finding, setFinding] = useState(false)
  const slashKeys = useRef<SlashKeys | null>(null)
  const latest = useRef({ openPath, onQuote, onNote })
  latest.current = { openPath, onQuote, onNote }

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new locale rebuilds the editor for the labels inside it
  useLayoutEffect(() => {
    const element = scroller.current
    if (!element?.parentElement) return
    const appendTo = element.parentElement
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
        bar: { element: bar, appendTo, scroller: element },
      }),
      editorProps: {
        scrollMargin: { top: 56, bottom: 24, left: 5, right: 5 },
        scrollThreshold: { top: 50, bottom: 16, left: 0, right: 0 },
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
    let reading: ReturnType<typeof setTimeout> | undefined
    let notPainted = () => {}
    let onScreen = false
    const read = () => {
      if (sync.readOn()) finish(false)
      else reading = setTimeout(read)
    }
    const seen = new ResizeObserver(() => {
      if (element.clientHeight > 0 === onScreen) return
      onScreen = !onScreen
      notPainted()
      clearTimeout(reading)
      if (onScreen && !sync.whole) notPainted = afterFirstPaint(read)
    })
    seen.observe(element)
    for (const act of ["pointerdown", "keydown", "beforeinput"])
      element.parentElement?.addEventListener(act, () => finish(true), { capture: true, signal: early.signal })
    show()
    return () => {
      seen.disconnect()
      notPainted()
      clearTimeout(reading)
      early.abort()
      window.removeEventListener("pagehide", flush)
      document.removeEventListener("visibilitychange", hide)
      doc.editors.delete(handIn)
      sync.stop()
      editor.destroy()
      setHeld(null)
      setFinding(false)
    }
  }, [doc, label, readOnly, locale, bar])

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

  useLayoutEffect(() => {
    const el = scroller.current
    if (!el || !finding) return
    const makeRoom = (on: boolean) => {
      const { scrollHeight, scrollTop } = el
      el.toggleAttribute("data-finding", on)
      if (scrollTop > 0) el.scrollTop = scrollTop + el.scrollHeight - scrollHeight
    }
    makeRoom(true)
    return () => makeRoom(false)
  }, [finding])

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
    const use = (what: "onQuote" | "onNote") => taking(editor, sync, () => latest.current[what])
    passageHosts.set(el, {
      ownsSelection: true,
      floats: () => readOnly && isTouch(),
      pick: () => use("onQuote"),
      note: () => use("onNote"),
    })
    return () => void passageHosts.delete(el)
  }, [whole, quoteKey, readOnly])

  const take = (what: "onQuote" | "onNote") => () =>
    held && taking(held.editor, held.sync, () => latest.current[what])?.()
  return (
    <div className={RICH} data-rich-editor="">
      {held && !low && (
        <DocTop trail={trail}>
          {lead?.(() => pageItems(held.editor, () => setFinding(true)))}
          {!readOnly && <TopTools editor={held.editor} openPath={openPath} />}
        </DocTop>
      )}
      {held && low && <DocTop trail={trail}>{lead?.(() => [])}</DocTop>}
      {held && low && (
        <PhoneBar
          editor={held.editor}
          openPath={openPath}
          onFind={() => setFinding(true)}
          onNote={onNote && take("onNote")}
          onQuote={onQuote && take("onQuote")}
        />
      )}
      {whole && finding && <FindBar editor={whole.editor} onClose={() => setFinding(false)} />}
      <div ref={scroller} className={RICH_SCROLL} data-quote-to={quoteKey} data-text-editor="" />
      {held && !readOnly && <BlockHandle editor={held.editor} scroller={scroller} />}
      {whole && (
        <SelectionBar
          editor={whole.editor}
          host={bar}
          openPath={openPath}
          onNote={onNote && take("onNote")}
          onQuote={onQuote && take("onQuote")}
        />
      )}
      {held && <SlashMenu editor={held.editor} keys={slashKeys} />}
    </div>
  )
}
