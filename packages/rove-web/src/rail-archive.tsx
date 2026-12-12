import { IconArchive } from "@tabler/icons-react"
import { useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { archiveBatch, archivePlan, archiveRisk } from "./archive-batch.ts"
import { isBot } from "./bots.ts"
import { DialogShell } from "./dialogs.tsx"
import { t, useLocale } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { repoLabel } from "./rail-labels.ts"
import { matchesSession, sessionRows } from "./sessions-data.ts"
import { useStore } from "./store.ts"
import { archiveFlow } from "./task-flows.tsx"
import { tc } from "./tui-copy.ts"
import { closeDialog, dialog, toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { RAIL_NAV, RAIL_NAV_ICON, railNavRowClass } from "./ui/page.ts"
import { rowClass } from "./ui/row.ts"
import { HINT, INPUT } from "./ui/text.ts"

const archiveLabel = (count: number) => (count === 1 ? t("menu.archiveOne") : t("menu.archiveMany", { count }))

export function openArchive(model: AppModel, ids: readonly string[], repo: string | null = null) {
  dialog.set(<SessionArchive model={model} initial={ids} repo={repo} />)
}

export function ArchiveButton({
  model,
  picked,
  clear,
}: { model: AppModel; picked: ReadonlySet<string>; clear: () => void }) {
  return (
    <div className={RAIL_NAV}>
      <Button
        variant="row"
        className={`rail-nav-row ${railNavRowClass(false)}`}
        onClick={() => {
          clear()
          openArchive(model, [...picked])
        }}
      >
        <IconArchive className={RAIL_NAV_ICON} aria-hidden="true" />
        <span>{archiveLabel(picked.size)}</span>
      </Button>
    </div>
  )
}

function SessionArchive({
  model,
  initial,
  repo,
}: { model: AppModel; initial: readonly string[]; repo: string | null }) {
  useLocale()
  const payload = useStore(model.tasks)
  useStore(model.tabs)
  useStore(model.remote)
  const [archived, setArchived] = useState(!repo && !initial.length)
  const [query, setQuery] = useState("")
  const [picked, setPicked] = useState(
    () => new Set(archivePlan(model, new Set(initial)).chosen.map((task) => task.id)),
  )
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const { tasks, blocked, chosen } = archivePlan(model, picked)
  const needle = query.trim().toLowerCase()
  const rows = sessionRows(payload && { ...payload, tasks }, repo, archived ? "archived" : "active").filter(
    (task) => !isBot(task) && matchesSession(task, needle),
  )
  if (!archived) {
    const original = new Set(initial)
    const priority = (task: TaskRow) => (original.has(task.id) ? 0 : task.pr?.lifecycle === "merged" ? 1 : 2)
    rows.sort((a, b) => priority(a) - priority(b))
  }
  const visible = new Set(rows)
  const hidden = chosen.filter((task) => !visible.has(task)).length
  const submit = async () => {
    setBusy(true)
    try {
      const { count, failed } = await archiveBatch(model, new Set(chosen.map((task) => task.id)))
      if (count) toast(count === 1 ? t("menu.archivedOne") : t("menu.archivedMany", { count }))
      if (!failed.length) closeDialog()
      else setErrors(failed)
    } finally {
      setBusy(false)
    }
  }
  return (
    <DialogShell
      wide
      title={repo ? t("menu.archiveSessions") : t("menu.archiveTitle")}
      onClose={busy ? () => {} : closeDialog}
    >
      {!repo && (
        <div className="flex gap-2">
          {([false, true] as const).map((mode) => (
            <Button
              key={String(mode)}
              disabled={busy}
              variant={mode === archived ? "filled" : "action"}
              aria-pressed={mode === archived}
              onClick={() => {
                setArchived(mode)
                setQuery("")
                setErrors([])
              }}
            >
              {t(mode ? "sessions.archived" : "sessions.active")}
            </Button>
          ))}
        </div>
      )}
      <input
        className={INPUT}
        type="search"
        value={query}
        placeholder={t("menu.searchSessions")}
        aria-label={t("menu.archiveSearch")}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className={HINT}>{t(archived ? "menu.archiveRestore" : "menu.archiveNote")}</div>
      <div className="-mx-2 flex min-h-0 flex-col gap-1 overflow-y-auto [&>*]:shrink-0">
        {errors.map((error) => (
          <div key={error} className="text-meta text-error wrap-anywhere">
            {error}
          </div>
        ))}
        {!rows.length && <div className={HINT}>{t("menu.archiveNone")}</div>}
        {rows.map((task) => {
          const why = blocked.get(task.id)
          const checked = picked.has(task.id) && !why
          const risk = archiveRisk(task)
          const merged = task.pr?.lifecycle === "merged"
          const ready = !risk && !why && !task.prChipStale
          const info = (
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-body text-ink">{task.label}</span>
              <span className="truncate text-meta text-muted" title={task.repo}>
                {(task.machine ? `${task.machine.label} · ` : "") + repoLabel(task.repo)} · {task.branch}
              </span>
              {!archived && (
                <span className="flex flex-wrap gap-x-2 text-meta">
                  {merged && (
                    <span className={ready ? "text-success" : "text-muted"}>
                      {t(ready ? "menu.archiveReady" : "menu.archiveMerged")}
                    </span>
                  )}
                  {risk && (
                    <span className={task.changes && "added" in task.changes ? "text-warning" : "text-subtle"}>
                      {risk}
                    </span>
                  )}
                  {why && <span className="text-muted">{why}</span>}
                </span>
              )}
            </span>
          )
          if (archived)
            return (
              <div key={task.id} className={rowClass({})}>
                {info}
                <Button
                  variant="compact"
                  disabled={task.deleting || task.machine?.stale}
                  onClick={() => void archiveFlow(model, task)}
                >
                  {tc("tasks", "menu.unarchive")}
                </Button>
              </div>
            )
          return (
            <label key={task.id} className={rowClass({ selected: checked })}>
              <input
                type="checkbox"
                className="accent-accent"
                disabled={busy || !!why}
                checked={checked}
                onChange={() => {
                  const next = new Set(picked)
                  if (checked) next.delete(task.id)
                  else next.add(task.id)
                  setPicked(next)
                }}
              />
              {info}
            </label>
          )
        })}
      </div>
      {!archived && hidden > 0 && (
        <span className="text-warning text-meta">{t("menu.archiveHidden", { count: hidden })}</span>
      )}
      {!archived && (
        <Button variant="filled" disabled={busy || !chosen.length} onClick={() => void submit()}>
          {archiveLabel(chosen.length)}
        </Button>
      )}
    </DialogShell>
  )
}
