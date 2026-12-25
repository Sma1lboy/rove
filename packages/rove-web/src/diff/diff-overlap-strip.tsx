import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Swap } from "@sma1lboy/rove-ui/motion.tsx"
import { useEffect, useState } from "react"
import type { DiffFileRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import { requestRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { openDiff } from "../panels/panel-state.ts"
import { useStore } from "../store.ts"
import type { Preview } from "../ui.ts"
import { PAGE, compareFiles, peers, revision } from "./diff-overlap.ts"

function state(file: DiffFileRow) {
  if (file.status === "U") return t("overlap.unmerged")
  if (file.committed) return t("overlap.both")
  return t(file.scope === "branch" ? "overlap.committed" : "overlap.local")
}

export function DiffOverlap({
  model,
  view,
  files,
  refresh,
}: {
  model: AppModel
  view: Preview
  files: readonly DiffFileRow[]
  refresh: () => void
}) {
  const tasks = useStore(model.tasks)?.tasks ?? []
  const current = tasks.find((row) => row.id === view.taskId)
  const others = current ? peers(tasks, current) : []
  const [offset, setOffset] = useState(0)
  const page = others.slice(offset, offset + PAGE)
  const key = revision(current ? [current, ...others] : [])
  const [initial] = useState(() => ({ key, ids: others.map((row) => row.id) }))
  const [expired, setExpired] = useState(false)
  const stale = expired || initial.key !== key
  const [result, setResult] = useState<Awaited<ReturnType<typeof compareFiles>> | null>(null)
  const client = model.client

  useEffect(() => {
    const timer = setTimeout(() => setExpired(true), 60_000)
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (stale || !initial.ids.length) return
    const controller = new AbortController()
    const read = async (taskId: string) =>
      (await requestRemembered<{ files: DiffFileRow[] }>(client, "diff.files", { taskId }, { freshMs: 5_000 })).files
    void compareFiles(files, view.path, initial.ids.slice(offset, offset + PAGE), read, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setResult(data)
      },
    )
    return () => controller.abort()
  }, [client, files, view.path, initial, offset, stale])

  if (!others.length || (!stale && !result)) return null
  const paged = others.length > PAGE
  if (!stale && !paged && !result?.count && !result?.failed) return null
  const next = t("overlap.nextSessions", { start: offset + 1, end: offset + page.length, total: others.length })
  return (
    <div className="mx-2 my-1 min-w-0 flex-none border-y border-line py-1 font-sans text-meta text-muted-foreground">
      <div className="flex items-center gap-1">
        <span className="min-w-0 flex-1 truncate font-medium text-ink" title={t("overlap.hint")}>
          {stale ? t("overlap.outdated") : result?.count ? t("overlap.sameFile") : t("overlap.checkSessions")}
        </span>
        {!stale && paged && (
          <Button
            variant="icon"
            title={next}
            aria-label={next}
            className="w-auto touch:w-auto grid-flow-col gap-1 px-1.5 whitespace-nowrap tabular-nums text-muted-foreground"
            onClick={() => {
              setResult(null)
              setOffset(offset + PAGE >= others.length ? 0 : offset + PAGE)
            }}
          >
            {offset + 1}–{offset + page.length} / {others.length}
            <Chevron right />
          </Button>
        )}
        <Button variant="icon" title={t("overlap.recheck")} aria-label={t("overlap.recheck")} onClick={refresh}>
          <Mark is="retry" />
        </Button>
      </div>
      {!stale && result && (
        <div className="max-h-36 overflow-y-auto">
          <Swap on={offset} className="block">
            {result.failed > 0 && <div>{t("overlap.unavailable", { n: result.failed })}</div>}
            {page.map((task) => {
              const matches = result.matches.filter((m) => m.id === task.id)
              if (!matches.length) return null
              const label = task.label || task.title || task.branch || task.id
              return (
                <div key={task.id} className="py-0.5">
                  <div className="truncate text-primary" title={label}>
                    {label}
                  </div>
                  {matches.map(({ id, here, there }) => {
                    const local = state(here)
                    const other = state(there)
                    const name = `${here.path} (${local}) → ${label} (${other})`
                    const split = here.path.lastIndexOf("/") + 1
                    return (
                      <Button
                        key={here.path}
                        variant="row"
                        title={name}
                        aria-label={name}
                        className="flex w-full items-center gap-2 rounded-item py-0.5 text-left hover:bg-hover touch:min-h-10 narrow:min-h-11"
                        onClick={() => {
                          model.select(id)
                          openDiff({ taskId: id, path: there.path, scope: there.scope })
                        }}
                      >
                        <span className="flex min-w-0 flex-1 font-mono">
                          <span className="min-w-0 truncate text-subtle">{here.path.slice(0, split)}</span>
                          <span className="max-w-full shrink-0 truncate text-ink">{here.path.slice(split)}</span>
                        </span>
                        <span
                          className={
                            here.status === "U" || there.status === "U" ? "text-error" : "text-muted-foreground"
                          }
                        >
                          {local === other ? local : `${local} → ${other}`}
                        </span>
                      </Button>
                    )
                  })}
                </div>
              )
            })}
            {result.count > result.matches.length &&
              t("overlap.moreMatches", { n: result.count - result.matches.length })}
          </Swap>
        </div>
      )}
    </div>
  )
}
