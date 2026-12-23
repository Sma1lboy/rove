import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { Fragment, type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { pathFrom } from "../browser/browser-url.ts"
import { t } from "../i18n/index.ts"
import { useHeldEnter } from "../keys/held-enter.ts"
import type { AppModel } from "../model.ts"
import { openFile } from "../panels/panel-state.ts"
import { followLinkTo } from "../shell/nav-history.ts"
import { composing } from "../terminal/composer/ime.ts"
import { Pending, SectionPending } from "../ui/controls/stale.tsx"
import { HINT } from "../ui/controls/text.ts"
import { CHEVRON_CELL, rowClass } from "../ui/rail/row.ts"
import { SEARCH_LINE_NO } from "../ui/shell/search.ts"
import { Marked } from "./marked.tsx"
import { type ResultRow, editSearch, hitText, resultRows, retrySearch, useTextSearch } from "./text-search.ts"

const DRAW_STEP = 300
const CHAR_PX = 7.5
const ROW_EXTRA_PX = 64

export function useSearchResults(model: AppModel, taskId: string, root: string | null) {
  const { files, closed, cursor, dir, stale, state, query, matchCase, wholeWord, regex } = useTextSearch(taskId)
  const rows = useMemo(() => resultRows(files, closed), [files, closed])
  const at = Math.min(cursor, Math.max(0, rows.length - 1))
  const fold = (path: string) => {
    const next = new Set(closed)
    if (!next.delete(path)) next.add(path)
    editSearch(taskId, { closed: next })
  }
  const take = (row: ResultRow | undefined) => {
    if (!row) return
    if (row.kind === "file") return fold(row.file.path)
    const path = dir ? pathFrom(`${dir}/${row.file.path}`, root ?? undefined) : row.file.path
    followLinkTo(model, taskId)
    openFile(taskId, path, { line: row.hit.line, hit: row.hit })
  }
  const waiting = state === "running" && (stale || rows.length === 0)
  const typed = JSON.stringify([query, dir, matchCase, wholeWord, regex])
  const enter = useHeldEnter(typed, waiting, (_, held) => {
    const row = rows[at]
    take(held && row?.kind === "file" && row.open ? rows[at + 1] : row)
  })
  const onKeyDown = (e: KeyboardEvent) => {
    if (composing(e) || (rows.length === 0 && !waiting)) return
    if (e.key === "ArrowDown") editSearch(taskId, { cursor: Math.min(rows.length - 1, at + 1) })
    else if (e.key === "ArrowUp") editSearch(taskId, { cursor: Math.max(0, at - 1) })
    else if (e.key === "Enter" && (e.target as HTMLElement).closest("input, [data-hit]")) enter()
    else return
    e.preventDefault()
  }
  return { rows, at, take, onKeyDown }
}

export function SearchResults(props: {
  model: AppModel
  taskId: string
  narrow: boolean
  results: ReturnType<typeof useSearchResults>
}) {
  const { model, taskId, narrow, results } = props
  const { rows, at, take } = results
  const search = useTextSearch(taskId)
  const box = useRef<HTMLDivElement>(null)
  const end = useRef<HTMLDivElement>(null)
  const [drawn, setDrawn] = useState(DRAW_STEP)
  const [room, setRoom] = useState<number>()
  const upTo = Math.max(drawn, at + 1)
  const size = narrow ? "file-narrow" : "file"

  const failed = search.state === "failed"
  useLayoutEffect(() => {
    const el = box.current
    if (failed || !el) return
    const measure = () => setRoom(Math.floor((el.clientWidth - ROW_EXTRA_PX) / CHAR_PX))
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [failed])
  const drawnFor = useRef(search.files)
  useEffect(() => {
    const swapped = drawnFor.current !== search.files
    drawnFor.current = search.files
    if (at > 0 && !swapped) box.current?.querySelector(`[data-hit="${at}"]`)?.scrollIntoView({ block: "nearest" })
  }, [at, search.files])
  useEffect(() => {
    if (!end.current || upTo >= rows.length) return
    const seen = new IntersectionObserver(
      (hits) => hits.some((hit) => hit.isIntersecting) && setDrawn(upTo + DRAW_STEP),
      { root: box.current, rootMargin: "800px 0px" },
    )
    seen.observe(end.current)
    return () => seen.disconnect()
  }, [upTo, rows.length])

  if (failed)
    return <SectionPending failed error={search.error ?? ""} onRetry={() => retrySearch(model.client, taskId)} />
  return (
    <div ref={box} className="min-h-0 flex-1 overflow-y-auto">
      {rows.length === 0 && search.state === "running" && <Pending rows={6} row="h-6" className="px-2" />}
      <div className={staleClass(search.stale)} aria-busy={search.stale || undefined}>
        {rows.slice(0, upTo).map((row, i) => {
          const pick = () => {
            editSearch(taskId, { cursor: i })
            take(row)
          }
          const { path, hits, more = 0 } = row.file
          if (row.kind === "file") {
            const cut = path.lastIndexOf("/") + 1
            return (
              <Button
                variant="row"
                key={path}
                data-hit={i}
                className={rowClass({ selected: i === at, size })}
                title={path}
                aria-expanded={row.open}
                onClick={pick}
              >
                <span className={CHEVRON_CELL}>
                  <Chevron right={!row.open} />
                </span>
                <span className="flex min-w-0 flex-1 items-baseline gap-2">
                  <span className="max-w-full flex-none truncate">{path.slice(cut)}</span>
                  <span className="min-w-0 truncate text-meta text-subtle-foreground">
                    {path.slice(0, Math.max(0, cut - 1))}
                  </span>
                </span>
                <span className="flex-none text-meta text-subtle-foreground tabular-nums">{hits.length + more}</span>
              </Button>
            )
          }
          const { text, ranges } = hitText(row.hit, room)
          return (
            <Fragment key={`${path}:${row.hit.line}`}>
              <Button
                variant="row"
                data-hit={i}
                className={rowClass({ selected: i === at, size })}
                title={`${path}:${row.hit.line}`}
                onClick={pick}
              >
                <span className={SEARCH_LINE_NO}>{row.hit.line}</span>
                <span className="min-w-0 flex-1 truncate font-mono text-meta whitespace-pre">
                  <Marked text={text} ranges={ranges} />
                </span>
              </Button>
              {more > 0 && row.hit === hits.at(-1) && (
                <p className={`${HINT} m-0 px-2 py-0.5`}>{t("find.more", { count: more.toLocaleString() })}</p>
              )}
            </Fragment>
          )
        })}
      </div>
      <div ref={end} />
    </div>
  )
}
