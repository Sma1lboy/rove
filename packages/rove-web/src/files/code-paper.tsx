import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { type ReactNode, useCallback, useRef, useState } from "react"
import { createPortal } from "react-dom"
import type { FileJump } from "../browser/file-jump.ts"
import { addToMessage } from "../docs/doc-actions.tsx"
import { SaveAlert } from "../docs/doc-head.tsx"
import { DocNotesBar } from "../docs/notes/doc-notes-bar.tsx"
import { useDocNotes } from "../docs/notes/use-doc-notes.ts"
import { EditorTools, type SourceTools } from "../editor/editor-tools.tsx"
import { SourceEditor } from "../editor/lazy-editor.ts"
import { type Passage, passageQuote } from "../editor/passage.ts"
import { ConflictBar, SaveNote, useSaveNote } from "../editor/save-bar.tsx"
import type { TextDoc } from "../editor/text-doc.ts"
import { t } from "../i18n/index.ts"
import { useNarrow } from "../shell/layout.ts"
import { passageHosts } from "../transcript/quote-selection.tsx"
import { toast } from "../ui.ts"
import { DocTool } from "../ui/controls/doc-bar.tsx"
import { DOC_BUBBLE, DOC_BUBBLE_RULE } from "../ui/controls/doc-paper.ts"
import { CODE_TOOLS } from "../ui/controls/editor.ts"
import { RICH } from "../ui/controls/rich-text.ts"
import { FileHead, type FileHeadProps } from "./file-head.tsx"
import type { FileSource } from "./file-source.ts"

export interface Writing {
  readonly on: boolean
  readonly set: (on: boolean) => void
}

function PhoneTools({ doc, tools, write }: { doc: TextDoc; tools: SourceTools | null; write: Writing }) {
  const note = useSaveNote(doc)
  return (
    <div
      className={CODE_TOOLS}
      data-code-tools=""
      role="toolbar"
      aria-label={t("docs.edit")}
      onMouseDown={(e) => e.preventDefault()}
    >
      {write.on && note && !note.tone && <SaveNote doc={doc} />}
      <EditorTools tools={tools} reading={!write.on} />
      <Button size="lg" onClick={() => write.set(!write.on)}>
        {t(write.on ? "dialog.done" : "docs.edit")}
      </Button>
    </div>
  )
}

export function CodePaper(props: {
  doc: TextDoc
  source: FileSource
  head: FileHeadProps
  pick: ReactNode
  jump?: FileJump | undefined
  mark?: FileJump | undefined
  write: Writing
}) {
  const narrow = useNarrow()
  const { doc, source, head, pick, jump, mark, write } = props
  const { model, task } = head
  const root = useRef<HTMLDivElement>(null)
  const { marks, goTo, show, annotate } = useDocNotes(doc, root)
  const [tools, setTools] = useState<SourceTools | null>(null)
  const [bubble] = useState(() => document.createElement("div"))
  const quote = useCallback(
    (passage: Passage) => {
      const text = passageQuote(source.path(), passage)
      if (text) void addToMessage(model, task, text, false)
    },
    [model, source, task],
  )
  const chosen = (what: "pick" | "note") => {
    const host = root.current?.querySelector<HTMLElement>("[data-quote-to]")
    return (host && passageHosts.get(host)?.[what]?.(document.createRange(), "")) || null
  }
  const note = () => (chosen("note") ?? (() => toast(t("docNotes.selectFirst"))))()
  const send = () => (chosen("pick") ?? (() => void addToMessage(model, task, `${source.path()} `, true)))()
  return (
    <div ref={root} className="contents" data-code-paper="">
      <SaveAlert doc={doc} />
      <ConflictBar doc={doc} />
      <div className={narrow ? `${RICH} [--code-top:8px]` : RICH}>
        {narrow ? (
          <PhoneTools doc={doc} tools={tools} write={write} />
        ) : (
          <FileHead {...head} doc={doc} tools={tools} onNote={note} onSend={send} />
        )}
        {pick && <div className="absolute top-12 right-2 z-3 narrow:top-2">{pick}</div>}
        <SourceEditor
          doc={doc}
          label={source.name}
          bubble={bubble}
          still={narrow && !write.on}
          {...(jump ? { jump } : {})}
          {...(mark ? { mark } : {})}
          marks={marks}
          goTo={goTo}
          quoteKey={source.key}
          placeKey={`${source.key}\0code`}
          onQuote={quote}
          onNote={annotate}
          onTools={setTools}
        />
        {createPortal(
          <div
            className={DOC_BUBBLE}
            role="toolbar"
            aria-label={t("rich.tools")}
            onMouseDown={(e) => e.preventDefault()}
          >
            <DocTool
              look="bubbleWords"
              icon="message-plus"
              label={t("docNotes.actionTitle")}
              text={t("rich.comment")}
              onClick={note}
            />
            <span className={DOC_BUBBLE_RULE} />
            <DocTool look="bubbleWords" icon="send" label={t("quote.action")} text={t("quote.action")} onClick={send} />
          </div>,
          bubble,
        )}
      </div>
      <DocNotesBar
        model={model}
        task={task}
        docKey={source.key}
        sessions={undefined}
        path={() => source.path()}
        text={() => doc.state.get().text}
        onShow={show}
      />
    </div>
  )
}
