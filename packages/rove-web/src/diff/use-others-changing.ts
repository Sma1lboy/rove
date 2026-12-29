import { useCallback, useEffect, useRef, useState } from "react"
import type { DiffFileRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import { useEveryRow } from "../lib/every-row.ts"
import { requestRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { openDiff } from "../panels/panel-state.ts"
import { type MenuItem, type Preview, openMenu } from "../ui.ts"
import { type Other, othersChanging, peers, revision, worthAsking } from "./diff-overlap.ts"

const AGAIN_MS = 30_000
const NONE: ReadonlyMap<string, readonly Other[]> = new Map()

export function useOthersChanging(model: AppModel, view: Preview, files: readonly DiffFileRow[] | null) {
  const rows = useEveryRow(model)
  const current = rows.find((row) => row.id === view.taskId)
  const asked = current ? worthAsking(peers(rows, current)) : []
  const ids = JSON.stringify(asked.map((row) => row.id))
  const key = revision(asked)
  const [round, setRound] = useState(0)
  const [found, setFound] = useState(NONE)
  const read = useRef({ key: "", at: 0 })
  const { client } = model

  useEffect(() => {
    if (read.current.at === 0 || read.current.key === key) return
    const timer = setTimeout(() => setRound((n) => n + 1), Math.max(0, read.current.at + AGAIN_MS - Date.now()))
    return () => clearTimeout(timer)
  }, [key])

  // biome-ignore lint/correctness/useExhaustiveDependencies: a round is one more look; the revision only starts one
  useEffect(() => {
    if (!files) return
    const controller = new AbortController()
    read.current = { key, at: Date.now() }
    const filesOf = async (taskId: string) =>
      (await requestRemembered<{ files: DiffFileRow[] }>(client, "diff.files", { taskId }, { freshMs: 5_000 })).files
    void othersChanging(files, view.path, JSON.parse(ids) as string[], filesOf, controller.signal).then((next) => {
      if (!controller.signal.aborted) setFound(next.size ? next : NONE)
    })
    return () => controller.abort()
  }, [client, files, view.path, ids, round])

  const menuOf = (others: readonly Other[]): MenuItem[] =>
    others.map(({ id, there }) => {
      const row = rows.find((one) => one.id === id)
      const state = there.status === "U" ? "conflict" : there.scope === "branch" ? "committed" : "uncommitted"
      return {
        label: t(`overlap.${state}`, { session: row?.label || row?.title || row?.branch || id }),
        run: () => {
          model.select(id)
          openDiff({ taskId: id, path: there.path, scope: there.scope })
        },
      }
    })
  const latest = useRef(menuOf)
  latest.current = menuOf
  const open = useCallback(
    (e: Parameters<typeof openMenu>[0], path: string) => openMenu(e, latest.current(found.get(path) ?? [])),
    [found],
  )
  return { countOf: (path: string) => found.get(path)?.length ?? 0, open }
}
