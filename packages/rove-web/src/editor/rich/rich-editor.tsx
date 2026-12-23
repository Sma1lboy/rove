import { Editor } from "@tiptap/core"
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { t, useLocale } from "../../i18n/index.ts"
import { useStore } from "../../store.ts"
import { passageHosts } from "../../transcript/quote-selection.tsx"
import { RICH, RICH_SCROLL, RICH_TEXT } from "../../ui/controls/rich-text.ts"
import { PANEL_BANNER } from "../../ui/shell/panel.ts"
import { SourceEditor } from "../lazy-editor.ts"
import type { Passage } from "../passage.ts"
import type { TextDoc } from "../text-doc.ts"
import { richExtensions } from "./extensions.ts"
import { type OpenPath, linkOpener } from "./link-actions.tsx"
import { mixedLineEndings } from "./markdown/document.ts"
import { sliceMarkdown } from "./plugins/clipboard.ts"
import type { SlashKeys } from "./plugins/slash.ts"
import { RichSync } from "./sync.ts"
import { FindBar } from "./ui/find-bar.tsx"
import { SlashMenu } from "./ui/slash-menu.tsx"
import { Toolbar } from "./ui/toolbar.tsx"

export interface RichEditorProps {
  doc: TextDoc
  label: string
  readOnly?: boolean
  openPath?: OpenPath
  quoteKey?: string
  onQuote?: (passage: Passage) => void
}

const MOST_CHARS = 1_500_000

const sourceOnly = (text: string): "size" | "lineEndings" | null =>
  text.length > MOST_CHARS ? "size" : mixedLineEndings(text) ? "lineEndings" : null

export function RichEditor(props: RichEditorProps) {
  useLocale()
  const { doc, label, readOnly, quoteKey, onQuote } = props
  const { outside } = useStore(doc.state)
  // biome-ignore lint/correctness/useExhaustiveDependencies: only text that came from outside can need the source view
  const why = useMemo(() => sourceOnly(doc.state.get().text), [doc, outside])
  if (!why) return <Rich {...props} />
  return (
    <div className={RICH}>
      <p className={`${PANEL_BANNER} mx-2 mt-0 mb-1.5`}>{t(`rich.sourceOnly.${why}`)}</p>
      <SourceEditor doc={doc} label={label} readOnly={readOnly} quoteKey={quoteKey} onQuote={onQuote} />
    </div>
  )
}

function passageIn(editor: Editor, sync: RichSync): Passage | null {
  const { selection, doc } = editor.state
  if (selection.empty) return null
  return { ...sync.markdown.lines(doc, selection), text: sliceMarkdown(editor.schema, selection.content()) }
}

function Rich({ doc, label, readOnly = false, openPath, quoteKey, onQuote }: RichEditorProps) {
  const locale = useLocale()
  const { outside } = useStore(doc.state)
  const scroller = useRef<HTMLDivElement>(null)
  const [held, setHeld] = useState<{ editor: Editor; sync: RichSync } | null>(null)
  const [finding, setFinding] = useState(false)
  const slashKeys = useRef<SlashKeys | null>(null)
  const latest = useRef({ openPath, onQuote })
  latest.current = { openPath, onQuote }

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
    const sync = new RichSync(editor, doc, () => scroller.current)
    const flush = () => {
      sync.send(true)
      doc.keepNow()
    }
    const hide = () => document.hidden && flush()
    editor.on("blur", () => sync.send())
    window.addEventListener("pagehide", flush)
    document.addEventListener("visibilitychange", hide)
    setHeld({ editor, sync })
    return () => {
      window.removeEventListener("pagehide", flush)
      document.removeEventListener("visibilitychange", hide)
      sync.stop()
      editor.destroy()
      setHeld(null)
      setFinding(false)
    }
  }, [doc, label, readOnly, locale])

  // biome-ignore lint/correctness/useExhaustiveDependencies: `outside` counts the replacements that did not come from this editor
  useEffect(() => void held?.sync.arrive(), [held, outside])

  useEffect(() => {
    const el = scroller.current
    if (!el || !held || !quoteKey) return
    passageHosts.set(el, {
      ownsSelection: true,
      pick: () => {
        const picked = passageIn(held.editor, held.sync)
        return picked && (() => latest.current.onQuote?.(picked))
      },
    })
    return () => void passageHosts.delete(el)
  }, [held, quoteKey])

  return (
    <div className={RICH} data-rich-editor="">
      {held && <Toolbar editor={held.editor} openPath={openPath} onFind={() => setFinding(true)} />}
      {held && finding && <FindBar editor={held.editor} onClose={() => setFinding(false)} />}
      <div ref={scroller} className={RICH_SCROLL} data-quote-to={quoteKey} data-text-editor="" />
      {held && <SlashMenu editor={held.editor} keys={slashKeys} />}
    </div>
  )
}
