/** What a `panel.section` component gets beyond the selected session's own fields: its branch's commits and the session list. */

import type { SlotCommit, SlotSession } from "@sma1lboy/rove-core/theme/package/index.ts"
import { useEffect, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import type { AppModel } from "../model.ts"
import type { Mode } from "../prefs-theme.ts"
import { lastReply, requestRemembered } from "../remembered.ts"
import { useStore } from "../store.ts"
import { engineColorForPack } from "./apply.ts"
import type { ThemePackageSummary } from "./runtime.ts"

interface Refs {
  readonly commits: readonly SlotCommit[]
}

const aheadOf = (task: TaskRow): number | undefined =>
  task.changes && !("unreadable" in task.changes) ? task.changes.ahead : undefined

const repoName = (task: TaskRow): string | undefined => (task.repo ? task.repo.split("/").pop() : undefined)

/**
 * The branch's commits ahead of its base, newest first.
 * ponytail: reread only when the count moves, so an amend or a rebase onto the same count shows the old
 * subjects until the next commit; key on the head sha once the row carries one.
 */
function useBranchCommits(model: AppModel, task: TaskRow, enabled: boolean): readonly SlotCommit[] | undefined {
  const ahead = aheadOf(task) ?? 0
  const [read, setRead] = useState<{ taskId: string; refs: Refs } | null>(null)
  useEffect(() => {
    if (!enabled || ahead === 0) return
    let live = true
    requestRemembered<Refs>(model, "diff.refs", { taskId: task.id }).then(
      (refs) => live && setRead({ taskId: task.id, refs }),
      () => {},
    )
    return () => {
      live = false
    }
  }, [enabled, model, task.id, ahead])
  if (!enabled) return undefined
  const refs = read?.taskId === task.id ? read.refs : lastReply<Refs>(model, "diff.refs", { taskId: task.id })
  return refs?.commits.slice(0, ahead) ?? []
}

/** `commits` and `sessions` for the active package's `panel.section` component; empty when it has none. */
export function usePanelSectionExtras(
  model: AppModel,
  task: TaskRow,
  pack: ThemePackageSummary | null,
  mode: Mode,
): { commits?: readonly SlotCommit[]; sessions?: readonly SlotSession[] } {
  const enabled = pack?.manifest.slots?.["panel.section"]?.component !== undefined
  const commits = useBranchCommits(model, task, enabled)
  const payload = useStore(model.tasks)
  if (!enabled) return {}
  const sessions = (payload?.tasks ?? []).map(
    (row): SlotSession => ({
      id: row.id,
      title: row.label,
      repo: repoName(row),
      branch: row.branch || undefined,
      engineName: row.engine?.name,
      engineColor: engineColorForPack(pack?.manifest, row.engine?.id ?? undefined, mode),
      statusKind: row.rowStatus?.kind ?? "idle",
      since: row.rowStatus?.since ?? 0,
      ahead: aheadOf(row),
      pr: row.pr?.number ? { number: row.pr.number, state: row.pr.lifecycle, url: row.pr.url } : undefined,
      selected: row.id === task.id,
      onSelect: () => model.select(row.id),
    }),
  )
  return { commits, sessions }
}
