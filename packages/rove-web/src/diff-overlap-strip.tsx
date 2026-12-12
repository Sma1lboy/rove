import { useEffect, useState } from "react"
import type { DiffFileRow } from "rove-bridge/protocol"
import { PAGE, compareFiles, peers, revision } from "./diff-overlap.ts"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { openDiff } from "./panel-state.ts"
import { useStore } from "./store.ts"
import type { Preview } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { Swap } from "./ui/motion.tsx"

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
      (await client.request<{ files: DiffFileRow[] }>("diff.files", { taskId })).files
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
  return (
    <div className="max-h-36 overflow-y-auto px-2.5 py-1 font-sans text-meta text-muted">
      <Swap on={stale ? "expired" : offset}>
        <span className="flex flex-wrap items-center gap-x-2">
          {stale ? t("overlap.outdated") : result?.count ? t("overlap.sameFile") : t("overlap.checkSessions")}
          {!stale && result?.failed ? t("overlap.unavailable", { n: result.failed }) : null}
          {!stale && paged && (
            <Button
              variant="link"
              hit="tight"
              onClick={() => {
                setResult(null)
                setOffset(offset + PAGE >= others.length ? 0 : offset + PAGE)
              }}
            >
              {t("overlap.nextSessions", { start: offset + 1, end: offset + page.length, total: others.length })}
            </Button>
          )}
          <Button variant="link" hit="tight" onClick={refresh}>
            {t("overlap.recheck")}
          </Button>
        </span>
        {!stale &&
          result?.matches.map(({ id, here, there }) => {
            const task = page.find((row) => row.id === id)
            if (!task) return null
            const label = task.label || task.title || task.branch || id
            const name = `${here.path} (${state(here)}) → ${label} (${state(there)})`
            return (
              <Button
                key={JSON.stringify([id, here.path])}
                variant="link"
                hit="tight"
                title={name}
                aria-label={name}
                className="flex w-full items-center gap-1 text-left"
                onClick={() => {
                  model.select(id)
                  openDiff({ taskId: id, path: there.path, scope: there.scope })
                }}
              >
                <span className="min-w-0 flex-1 truncate font-mono">{here.path}</span>
                <span className={here.status === "U" ? "text-error" : "text-subtle"}>{state(here)}</span>→
                <span className="min-w-0 flex-1 truncate">{label}</span>
                <span className={there.status === "U" ? "text-error" : "text-subtle"}>{state(there)}</span>
              </Button>
            )
          })}
        {!stale &&
          result &&
          result.count > result.matches.length &&
          t("overlap.moreMatches", { n: result.count - result.matches.length })}
      </Swap>
    </div>
  )
}
