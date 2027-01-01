import { Select } from "@sma1lboy/rove-ui/select.tsx"
import { type ReactNode, useMemo } from "react"
import { ENCODINGS, ENCODING_NAMES, type Encoding } from "../artifacts/data/decode.ts"
import type { FileJump } from "../browser/file-jump.ts"
import { SaveAlert } from "../docs/doc-head.tsx"
import { unsaved, useTextDoc } from "../editor/text-doc.ts"
import { t, useLocale } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { useNarrow } from "../shell/layout.ts"
import { SectionPending } from "../ui/controls/stale.tsx"
import { SIDE_EMPTY } from "../ui/shell/panel.ts"
import { CodePaper, type Writing } from "./code-paper.tsx"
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
  jump?: FileJump
  mark?: FileJump
  head: FileHeadProps
  write: Writing
  reading?: ReactNode
}) {
  useLocale()
  const { model, taskId, path, shown, jump, mark, head, write, reading } = props
  const narrow = useNarrow()
  const source = useMemo(() => fileSource(model, taskId, path), [model, taskId, path])
  const { doc, state } = useTextDoc(source, shown)
  const retry = () => void doc.refresh()
  useOpenedAgain(taskId, path, state.phase === "failed" && retry)
  const readOnly = state.disk?.readOnly
  const picked = source.picked()

  const pick = (state.conflict?.disk?.readOnly === "encoding" ||
    (picked && state.disk?.encoding && !unsaved(state))) && (
    <EncodingPick source={source} onPick={() => void doc.readAgain()} />
  )
  const page = (body: ReactNode) =>
    narrow ? (
      <>
        <SaveAlert doc={doc} />
        {body}
      </>
    ) : (
      <FileBelow>
        <FileHead {...head} doc={doc} />
        <SaveAlert doc={doc} />
        {body}
      </FileBelow>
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
  return <CodePaper doc={doc} source={source} head={head} pick={pick} jump={jump} mark={mark} write={write} />
}
