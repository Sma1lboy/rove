import { type ReactNode, useCallback, useMemo, useState } from "react"
import type { FileJump } from "../browser/file-jump.ts"
import { addToMessage } from "../docs/doc-actions.tsx"
import { EditorTools, type SourceTools } from "../editor/editor-tools.tsx"
import { SourceEditor } from "../editor/lazy-editor.ts"
import { type Passage, passageQuote } from "../editor/passage.ts"
import { ConflictBar, SaveNote } from "../editor/save-bar.tsx"
import { useTextDoc } from "../editor/text-doc.ts"
import { t, useLocale } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { SOURCE_BAR } from "../ui/controls/editor.ts"
import { SectionPending } from "../ui/controls/stale.tsx"
import { SIDE_EMPTY } from "../ui/shell/panel.ts"
import { fileSource } from "./file-source.ts"

export function FileEditor(props: {
  model: AppModel
  taskId: string
  path: string
  shown: boolean
  quoteTo: string
  jump?: FileJump
  modes?: ReactNode
}) {
  useLocale()
  const { model, taskId, path, shown, quoteTo, jump, modes } = props
  const source = useMemo(() => fileSource(model, taskId, path), [model, taskId, path])
  const { doc, state } = useTextDoc(source, shown)
  const quote = useCallback(
    (passage: Passage) => {
      const text = passageQuote(source.path(), passage)
      if (text) void addToMessage(model, { id: quoteTo }, text, false)
    },
    [model, source, quoteTo],
  )
  const readOnly = state.disk?.readOnly
  const [tools, setTools] = useState<SourceTools | null>(null)

  const bar = (
    <div className={SOURCE_BAR}>
      {modes}
      <SaveNote doc={doc} />
      {state.phase === "ready" && !readOnly && <EditorTools tools={tools} />}
    </div>
  )

  if (state.phase === "loading" || state.phase === "failed")
    return (
      <>
        {bar}
        <SectionPending
          failed={state.phase === "failed"}
          error={state.error}
          rows={8}
          className="px-3"
          onRetry={() => void doc.refresh()}
        />
      </>
    )
  if (state.phase === "gone" || readOnly)
    return (
      <>
        {bar}
        <p className={SIDE_EMPTY}>
          {t(!readOnly ? "editor.fileGone" : readOnly === "too-large" ? "editor.fileTooLarge" : "editor.fileNotText")}
        </p>
      </>
    )
  return (
    <>
      {bar}
      <ConflictBar doc={doc} />
      <SourceEditor
        doc={doc}
        label={source.name}
        lineNumbers
        jump={jump}
        quoteKey={source.key}
        onQuote={quote}
        onTools={setTools}
      />
    </>
  )
}
