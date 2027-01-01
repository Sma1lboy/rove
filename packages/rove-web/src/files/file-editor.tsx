import { Select } from "@sma1lboy/rove-ui/select.tsx"
import { type ReactNode, useCallback, useMemo, useState } from "react"
import { ENCODINGS, ENCODING_NAMES, type Encoding } from "../artifacts/data/decode.ts"
import type { FileJump } from "../browser/file-jump.ts"
import { addToMessage } from "../docs/doc-actions.tsx"
import { SaveAlert } from "../docs/doc-head.tsx"
import { EditorTools, type SourceTools } from "../editor/editor-tools.tsx"
import { SourceEditor } from "../editor/lazy-editor.ts"
import { type Passage, passageQuote } from "../editor/passage.ts"
import { ConflictBar, SaveNote } from "../editor/save-bar.tsx"
import { unsaved, useTextDoc } from "../editor/text-doc.ts"
import { t, useLocale } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { SOURCE_BAR } from "../ui/controls/editor.ts"
import { SectionPending } from "../ui/controls/stale.tsx"
import { SIDE_EMPTY } from "../ui/shell/panel.ts"
import { CodePaper } from "./code-paper.tsx"
import { FileBelow, FileHead, type FileHeadProps } from "./file-head.tsx"
import { type FileSource, fileSource } from "./file-source.ts"
import { useOpenedAgain } from "./open-again.ts"

const PICKS = ENCODINGS.filter((value) => value !== "utf-8")

function EncodingPick({ source, onPick }: { source: FileSource; onPick: () => void }) {
  const picked = source.picked()
  const picks: { value: Encoding | ""; label: string }[] = PICKS.map((value) => ({
    value,
    label: ENCODING_NAMES[value],
  }))
  if (!picked) picks.unshift({ value: "", label: t("editor.pickEncoding") })
  return (
    <Select
      label={t("dataView.encoding")}
      value={picked ?? ""}
      picks={picks}
      onPick={(next) => {
        if (next === "") return
        source.pick(next)
        onPick()
      }}
    />
  )
}

export function FileEditor(props: {
  model: AppModel
  taskId: string
  path: string
  shown: boolean
  quoteTo: string
  jump?: FileJump
  mark?: FileJump
  modes?: ReactNode
  head?: FileHeadProps | undefined
  reading?: ReactNode
}) {
  useLocale()
  const { model, taskId, path, shown, quoteTo, jump, mark, modes, head, reading } = props
  const source = useMemo(() => fileSource(model, taskId, path), [model, taskId, path])
  const { doc, state } = useTextDoc(source, shown)
  const quote = useCallback(
    (passage: Passage) => {
      const text = passageQuote(source.path(), passage)
      if (text) void addToMessage(model, { id: quoteTo }, text, false)
    },
    [model, source, quoteTo],
  )
  const retry = () => void doc.refresh()
  useOpenedAgain(taskId, path, state.phase === "failed" && retry)
  const readOnly = state.disk?.readOnly
  const [tools, setTools] = useState<SourceTools | null>(null)
  const picked = source.picked()

  const pick = (state.conflict?.disk?.readOnly === "encoding" ||
    (picked && state.disk?.encoding && !unsaved(state))) && (
    <EncodingPick source={source} onPick={() => void doc.readAgain()} />
  )
  const bar = head ? (
    <>
      <FileHead {...head} doc={doc} />
      <SaveAlert doc={doc} />
    </>
  ) : (
    <div className={SOURCE_BAR}>
      {modes}
      <SaveNote doc={doc} />
      {pick && <span className="ml-auto flex min-w-0 shrink-99">{pick}</span>}
      {state.phase === "ready" && !readOnly && <EditorTools tools={tools} />}
    </div>
  )

  const page = (body: ReactNode) =>
    head ? (
      <FileBelow>
        {bar}
        {body}
      </FileBelow>
    ) : (
      <>
        {bar}
        {body}
      </>
    )

  if (state.phase === "loading" || state.phase === "failed")
    return page(
      <SectionPending
        failed={state.phase === "failed"}
        error={state.error}
        rows={8}
        className="px-3"
        onRetry={retry}
      />,
    )
  if (state.phase === "ready" && readOnly === "encoding")
    return page(
      <>
        <div className="flex flex-col items-start gap-2 px-3 py-2" data-pick-encoding="">
          <p>
            {picked ? t("editor.encodingWrong", { encoding: ENCODING_NAMES[picked] }) : t("editor.encodingUnknown")}
          </p>
          <EncodingPick source={source} onPick={() => void doc.readAgain()} />
        </div>
        {reading}
      </>,
    )
  if (state.phase === "ready" && readOnly === "too-large" && reading) return page(reading)
  if (state.phase === "gone" || readOnly)
    return page(
      <p className={SIDE_EMPTY}>
        {t(!readOnly ? "editor.fileGone" : readOnly === "too-large" ? "editor.fileTooLarge" : "editor.fileNotText")}
      </p>,
    )
  if (head) return <CodePaper doc={doc} source={source} head={head} pick={pick} jump={jump} mark={mark} />
  return page(
    <>
      <ConflictBar doc={doc} />
      <SourceEditor
        doc={doc}
        label={source.name}
        lineNumbers
        jump={jump}
        mark={mark}
        quoteKey={source.key}
        onQuote={quote}
        onTools={setTools}
      />
    </>,
  )
}
