import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import {
  Fragment,
  type KeyboardEvent,
  type MouseEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { pathFrom } from "../browser/browser-url.ts"
import { t } from "../i18n/index.ts"
import { useHeldEnter } from "../keys/held-enter.ts"
import type { AppModel } from "../model.ts"
import { openFile } from "../panels/panel-state.ts"
import { followLinkTo } from "../shell/nav-history.ts"
import { composing } from "../terminal/composer/ime.ts"
import { type MenuItem, openMenu } from "../ui.ts"
import { Pending, SectionPending } from "../ui/controls/stale.tsx"
import { rowClass } from "../ui/rail/row.ts"
import { PANE_FADE, PANE_HINT, PANE_INSET, PANE_LEAD, PANE_NOTE, PANE_SCROLL } from "../ui/shell/pane.tsx"
import { Marked } from "./marked.tsx"
import { type ResultRow, editSearch, hitText, resultRows, retrySearch, useTextSearch } from "./text-search.ts"

const DRAW_STEP = 300
const CHAR_PX = 7.5
const ROW_EXTRA_PX = 80

export function useSearchResults(model: AppModel, taskId: string, root: string | null) {
  const { files, closed, cursor, dir, stale, state, query, matchCase, wholeWord, regex } = useTextSearch(taskId)
  const rows = useMemo(() => resultRows(files, closed), [files, closed])
  const at = Math.min(cursor, Math.max(0, rows.length - 1))
  const fold = (path: string) => {
    const next = new Set(closed)
    if (!next.delete(path)) next.add(path)
    editSearch(taskId, { closed: next })
  }
  const pathOf = ({ file }: ResultRow) => (dir ? pathFrom(`${dir}/${file.path}`, root ?? undefined) : file.path)
  const take = (row: ResultRow | undefined) => {
    if (!row) return
    if (row.kind === "file") return fold(row.file.path)
    followLinkTo(model, taskId)
    openFile(taskId, pathOf(row), { line: row.hit.line, hit: row.hit })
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
  return { rows, at, take, pathOf, onKeyDown }
}

export function SearchResults(props: {
  model: AppModel
  taskId: string
  narrow: boolean
  results: ReturnType<typeof useSearchResults>
  menuFor: (file: { path: string; label: string; dir: boolean }) => MenuItem[]
}) {
  const { model, taskId, narrow, results, menuFor } = props
  const { rows, at, take, pathOf } = results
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
    <div ref={box} className={`${PANE_SCROLL} ${PANE_FADE} flex-1`}>
      {rows.length === 0 && search.state === "running" && <Pending rows={6} row="h-6" className={PANE_INSET} />}
      <div className={staleClass(search.stale)} aria-busy={search.stale || undefined}>
        {rows.slice(0, upTo).map((row, i) => {
          const pick = () => {
            editSearch(taskId, { cursor: i })
            take(row)
          }
          const { path, hits, more = 0 } = row.file
          const showMenu = (e: MouseEvent<HTMLElement>) => {
            editSearch(taskId, { cursor: i })
            openMenu(e, menuFor({ path: pathOf(row), label: path.slice(path.lastIndexOf("/") + 1), dir: false }))
          }
          if (row.kind === "file") {
            const cut = path.lastIndexOf("/") + 1
            return (
              <Button
                variant="row"
                key={path}
                data-hit={i}
                className={rowClass({ selected: i === at, size, pane: true })}
                title={path}
                aria-expanded={row.open}
                onClick={pick}
                onContextMenu={showMenu}
              >
                <span className={PANE_LEAD} data-align-left="panel">
                  <Chevron right={!row.open} />
                </span>
                <span className="flex min-w-0 flex-1 items-baseline gap-2" data-align-left="pane-text">
                  <span className="max-w-full flex-none truncate font-medium">{path.slice(cut)}</span>
                  <span className="min-w-0 truncate text-meta text-subtle-foreground">
                    {path.slice(0, Math.max(0, cut - 1))}
                  </span>
                </span>
                <span className={PANE_NOTE} data-align-right="pane-end">
                  {hits.length + more}
                </span>
              </Button>
            )
          }
          const { text, ranges } = hitText(row.hit, room)
          return (
            <Fragment key={`${path}:${row.hit.line}`}>
              <Button
                variant="row"
                data-hit={i}
                className={rowClass({ selected: i === at, size, pane: true })}
                title={`${path}:${row.hit.line}`}
                onClick={pick}
                onContextMenu={showMenu}
              >
                <span className={PANE_LEAD} data-align-left="panel" />
                <span
                  className="min-w-0 flex-1 truncate font-mono text-meta whitespace-pre"
                  data-align-left="pane-text"
                >
                  <Marked text={text} ranges={ranges} />
                </span>
                <span className={PANE_NOTE} data-align-right="pane-end">
                  {row.hit.line}
                </span>
              </Button>
              {more > 0 && row.hit === hits.at(-1) && (
                <p className={PANE_HINT}>{t("find.more", { count: more.toLocaleString() })}</p>
              )}
            </Fragment>
          )
        })}
      </div>
      <div ref={end} />
    </div>
  )
}
