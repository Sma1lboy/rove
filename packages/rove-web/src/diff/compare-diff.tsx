import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { useEffect, useMemo, useState } from "react"
import { t } from "../i18n/index.ts"
import { lastReply, requestRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { type Loaded, load } from "../sessions/preview-load.ts"
import { Chip } from "../ui/controls/chip.tsx"
import { Pending } from "../ui/controls/stale.tsx"
import { PLACEHOLDER_LINE } from "../ui/controls/text.ts"
import { CMP_DIFF, CMP_DIFF_FILE, CMP_DIFF_NAME } from "../ui/review/compare.ts"
import {
  DIFF_FILE_NAME,
  DIFF_GUTTER,
  OLD_GUTTER,
  diffCodeClass,
  diffRowClass,
  diffSignClass,
} from "../ui/review/diff-row.ts"
import { type DiffRow, fileStats } from "./diff.ts"

const MAX_ROWS = 400

export function CompareDiff(props: {
  model: AppModel
  taskId: string
  scope: "working" | "branch"
  refresh: string
  offline: boolean
  onOpen: (path: string) => void
}) {
  const { model, taskId, scope, offline } = props
  const params = { taskId, path: ".", scope }
  const lastRead = (): Loaded | null => {
    const last = lastReply<unknown>(model, "diff.file", params)
    return last === undefined ? null : load(last, ".", false)
  }
  const [loaded, setLoaded] = useState(lastRead)
  const [stale, setStale] = useState(loaded !== null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: refresh is the reread trigger
  useEffect(() => {
    if (offline) {
      setLoaded(lastRead())
      return setStale(false)
    }
    let live = true
    requestRemembered<unknown>(model, "diff.file", { taskId, path: ".", scope }).then(
      (data) => {
        if (!live) return
        setLoaded(load(data, ".", false))
        setStale(false)
      },
      (err) => {
        if (!live) return
        setLoaded({ kind: "text", text: err instanceof Error ? err.message : String(err), error: true })
        setStale(false)
      },
    )
    return () => {
      live = false
    }
  }, [model, taskId, scope, props.refresh, offline])

  const rows = useMemo(
    () => (loaded?.kind === "rows" ? loaded.rows.filter((row) => row.kind !== "meta" || row.stub !== undefined) : []),
    [loaded],
  )
  const stats = useMemo(() => fileStats(rows), [rows])
  const more = rows.length - MAX_ROWS

  if (!loaded && offline) return null
  if (!loaded)
    return (
      <div className={CMP_DIFF}>
        <Pending rows={8} row="h-5" className="px-3" />
      </div>
    )
  return (
    <div key={scope} className={`${CMP_DIFF} ${staleClass(stale)}`} aria-busy={stale || undefined}>
      {loaded.kind === "text" &&
        (loaded.error ? (
          <ErrorLine className="mx-2.5 my-3">{loaded.text}</ErrorLine>
        ) : (
          <p className={PLACEHOLDER_LINE}>{loaded.text}</p>
        ))}
      {rows.slice(0, MAX_ROWS).map((row, i) =>
        row.kind === "file" ? (
          <FileRow
            // biome-ignore lint/suspicious/noArrayIndexKey: rows are rebuilt whole on every read
            key={i}
            row={row}
            stat={stats.get(i)}
            onOpen={props.onOpen}
          />
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: rows are rebuilt whole on every read
          <div key={i} className={diffRowClass(row.kind, { cursor: false, noted: false })}>
            <span className={OLD_GUTTER}>{row.oldNo ?? ""}</span>
            <span className={DIFF_GUTTER}>{row.newNo ?? ""}</span>
            <span className={diffSignClass(row.kind, false)}>
              {row.kind === "add" ? "+" : row.kind === "del" ? "−" : " "}
            </span>
            <span className={diffCodeClass(row.kind)}>{row.text}</span>
          </div>
        ),
      )}
      {more > 0 && (
        <Button hit="tight" className="mx-3 my-2 font-sans text-meta" onClick={() => props.onOpen(".")}>
          {t("compare.moreLines", { count: more })}
        </Button>
      )}
    </div>
  )
}

function FileRow(props: {
  row: DiffRow
  stat: { added: number; removed: number } | undefined
  onOpen: (path: string) => void
}) {
  const { row, stat } = props
  return (
    <Button
      variant="row"
      title={row.text}
      className={`${diffRowClass("file", { cursor: false, noted: false })} ${CMP_DIFF_FILE}`}
      onClick={() => props.onOpen(row.path ?? ".")}
    >
      <span />
      <span className={DIFF_FILE_NAME}>
        <span className={CMP_DIFF_NAME}>{row.text}</span>
        {stat?.added ? <Chip tone="added">+{stat.added}</Chip> : null}
        {stat?.removed ? <Chip tone="removed">−{stat.removed}</Chip> : null}
      </span>
    </Button>
  )
}
