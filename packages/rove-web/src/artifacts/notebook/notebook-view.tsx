import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { Suspense, memo, useMemo, useRef } from "react"
import { t, useLocale } from "../../i18n/index.ts"
import { useKeptScroll } from "../../lib/kept/scroll-hold.ts"
import type { AppModel } from "../../model.ts"
import * as s from "../../ui/chat/transcript.ts"
import { CopyButton } from "../../ui/controls/copy-button.tsx"
import { Pending } from "../../ui/controls/stale.tsx"
import { PLACEHOLDER_LINE } from "../../ui/controls/text.ts"
import { NOTEBOOK, NOTEBOOK_CELL, NOTEBOOK_CODE, NOTEBOOK_COPY, NOTEBOOK_COUNT } from "../../ui/shell/notebook.ts"
import { ARTIFACT_NOTE } from "../../ui/shell/panel.ts"
import { readArtifactScroll, writeArtifactScroll } from "../artifact-scroll.ts"
import type { DataProps } from "../data/data-view.tsx"
import { useDataWork, useWorked } from "../data/data-work.ts"
import { CellOutput, NotebookMarkdown } from "./cell-outputs.tsx"
import { CodeText } from "./code-text.tsx"
import { useNear } from "./near.ts"
import type { Notebook, NotebookCell } from "./notebook-parse.ts"

export function NotebookView({ model, taskId, file, viewKey, path, notice }: DataProps) {
  useLocale()
  const work = useDataWork()
  const { parts } = file
  const version = parts && `${parts.version} ${parts.bytes.length}`
  const read = useWorked<Notebook>(work, version, () => ({
    op: "notebook",
    bytes: parts?.bytes ?? new Uint8Array(),
    whole: parts?.whole ?? true,
  }))
  const book = read.value
  const scroller = useRef<HTMLDivElement>(null)
  const onScroll = useKeptScroll(scroller, viewKey, book !== undefined, readArtifactScroll, writeArtifactScroll)

  if (read.error) return <ErrorLine className="mx-2.5 my-3">{read.error}</ErrorLine>
  if (!book) return <Pending rows={8} className="px-3 py-2" />
  const { cells, fault, problem } = book
  const place = { line: fault?.line ?? 1, column: fault?.column ?? 1 }
  const nothing =
    problem === "json"
      ? t("notebook.broken", place)
      : problem === "shape"
        ? t("notebook.shape")
        : cells.length === 0
          ? t("notebook.empty")
          : null
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {notice}
      {nothing === null && fault && <p className={ARTIFACT_NOTE}>{t("notebook.fault", place)}</p>}
      {nothing !== null ? (
        <p className={PLACEHOLDER_LINE}>{nothing}</p>
      ) : (
        <div
          ref={scroller}
          data-notebook=""
          aria-busy={read.pending || undefined}
          className={`${NOTEBOOK} ${staleClass(read.pending)}`}
          onScroll={onScroll}
        >
          {cells.map((cell, n) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a cell's place in the file is its identity
            <Cell key={n} cell={cell} number={n + 1} setups={book.setups} model={model} taskId={taskId} path={path} />
          ))}
        </div>
      )}
    </div>
  )
}

const LINE_PX = 19

const Cell = memo(function Cell(props: {
  cell: NotebookCell
  number: number
  setups: readonly string[]
  model: AppModel
  taskId: string
  path: string
}) {
  const { cell, number, setups, model, taskId, path } = props
  const { source, attachments } = cell
  const box = useRef<HTMLElement>(null)
  const near = useNear(box, { margin: 1200, stay: true })
  const from = useMemo(() => ({ model, taskId, path, attachments }), [model, taskId, path, attachments])
  const guess = useMemo(
    () => 34 + LINE_PX * source.split("\n").length + 60 * cell.outputs.length,
    [source, cell.outputs],
  )
  const plain = <p className={s.MD_P}>{source}</p>
  return (
    <section
      ref={box}
      data-cell={cell.kind}
      className={NOTEBOOK_CELL}
      style={{ containIntrinsicBlockSize: `auto ${guess}px` }}
    >
      <span className={NOTEBOOK_COUNT}>{cell.kind === "code" && `[${cell.count ?? " "}]`}</span>
      <div className="flex min-w-0 flex-col gap-2">
        {cell.kind !== "markdown" ? (
          <div className="group/code relative">
            <pre className={NOTEBOOK_CODE}>
              <code className="font-mono">
                {cell.kind === "raw" ? source : <CodeText source={source} language={cell.language} near={near} />}
              </code>
            </pre>
            <span className={NOTEBOOK_COPY}>
              <CopyButton label={t("transcript.copyCode")} text={source} />
            </span>
          </div>
        ) : near ? (
          <Suspense fallback={<div className="invisible">{plain}</div>}>
            <NotebookMarkdown {...from} source={source} />
          </Suspense>
        ) : (
          plain
        )}
        {cell.outputs.map((output, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: an output's place in its cell is its identity
          <CellOutput key={i} output={output} near={near} number={number} setups={setups} from={from} />
        ))}
      </div>
    </section>
  )
})
