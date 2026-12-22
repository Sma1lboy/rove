import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Checkbox } from "@sma1lboy/rove-ui/check-row.tsx"
import { INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { navRowClass } from "@sma1lboy/rove-ui/nav-row.tsx"
import { useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { isBot } from "../bots/bots.ts"
import { t, useLocale } from "../i18n/index.ts"
import { everyRow } from "../lib/every-row.ts"
import type { AppModel } from "../model.ts"
import { matchesSession, sessionRows } from "../sessions/sessions-data.ts"
import { archiveFlow } from "../sessions/task-flows.tsx"
import { isNarrow, openSessions } from "../shell/layout.ts"
import { tc } from "../shell/tui-copy.ts"
import { useStore } from "../store.ts"
import { closeDialog, dialog, toast } from "../ui.ts"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { HINT } from "../ui/controls/text.ts"
import { railPickBar } from "../ui/rail/rail.ts"
import { rowClass } from "../ui/rail/row.ts"
import { archiveBatch, archivePlan, archiveRisk } from "./archive-batch.ts"
import { repoLabel } from "./rail-labels.ts"
import { archiveMany } from "./rail-pick.tsx"

export const archiveLabel = (count: number) => (count === 1 ? t("menu.archiveOne") : t("menu.archiveMany", { count }))

export function openArchive(model: AppModel, ids: readonly string[]) {
  if (isNarrow()) return openSessions("", "archived")
  dialog.set(<SessionArchive model={model} initial={ids} />)
}

export function ArchiveButton({
  model,
  picked,
  clear,
}: { model: AppModel; picked: ReadonlySet<string>; clear: () => void }) {
  const open = picked.size > 0
  const lastCount = useRef(0)
  if (open) lastCount.current = picked.size
  return (
    <div className={railPickBar(open)} inert={!open} aria-hidden={!open}>
      <Button
        variant="row"
        className={`rail-nav-row ${navRowClass(false)}`}
        onClick={() => {
          clear()
          const ids = new Set(picked)
          void archiveMany(
            model,
            everyRow(model).filter((task) => ids.has(task.id)),
          )
        }}
      >
        <Icon name="archive" size="md" className="mr-2" />
        <span>{archiveLabel(lastCount.current)}</span>
      </Button>
    </div>
  )
}

function SessionArchive({ model, initial }: { model: AppModel; initial: readonly string[] }) {
  useLocale()
  const payload = useStore(model.tasks)
  useStore(model.tabs)
  useStore(model.remote)
  const [archived, setArchived] = useState(!initial.length)
  const [query, setQuery] = useState("")
  const [picked, setPicked] = useState(
    () => new Set(archivePlan(model, new Set(initial)).chosen.map((task) => task.id)),
  )
  const { busy, errors, setErrors, submit } = useArchiveSubmit(model, closeDialog)
  const { tasks, blocked, chosen } = archivePlan(model, picked)
  const needle = query.trim().toLowerCase()
  const rows = sessionRows(payload && { ...payload, tasks }, null, archived ? "archived" : "active").filter(
    (task) => !isBot(task) && matchesSession(task, needle),
  )
  if (!archived) {
    const original = new Set(initial)
    const priority = (task: TaskRow) => (original.has(task.id) ? 0 : task.pr?.lifecycle === "merged" ? 1 : 2)
    rows.sort((a, b) => priority(a) - priority(b))
  }
  const visible = new Set(rows)
  const hidden = chosen.filter((task) => !visible.has(task)).length
  return (
    <DialogShell wide title={t("menu.archiveTitle")} onClose={busy ? () => {} : closeDialog}>
      <div className="flex gap-2">
        {([false, true] as const).map((mode) => (
          <Button
            key={String(mode)}
            disabled={busy}
            tone={mode === archived ? "primary" : "neutral"}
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
          <ErrorLine key={error}>{error}</ErrorLine>
        ))}
        {!rows.length && <div className={HINT}>{t("menu.archiveNone")}</div>}
        {rows.map((task) => {
          const why = blocked.get(task.id)
          const checked = picked.has(task.id) && !why
          const info = (
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-body text-ink">{task.label}</span>
              <span className="truncate text-meta text-muted-foreground" title={task.repo}>
                {(task.machine ? `${task.machine.label} · ` : "") + repoLabel(task.repo)} · {task.branch}
              </span>
              {!archived && <ArchiveFlags task={task} why={why} />}
            </span>
          )
          if (archived)
            return (
              <div key={task.id} className={rowClass({})}>
                {info}
                <Button
                  variant="icon"
                  aria-label={tc("tasks", "menu.unarchive")}
                  title={tc("tasks", "menu.unarchive")}
                  disabled={task.deleting || task.machine?.stale}
                  onClick={() => void archiveFlow(model, task)}
                >
                  <Icon name="archive-off" />
                </Button>
              </div>
            )
          return (
            // biome-ignore lint/a11y/noLabelWithoutControl: Checkbox is the control
            <label key={task.id} className={rowClass({ selected: checked })}>
              <Checkbox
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
        <Button tone="primary" disabled={busy || !chosen.length} onClick={() => void submit(chosen)}>
          {archiveLabel(chosen.length)}
        </Button>
      )}
    </DialogShell>
  )
}

export function ArchiveFlags({ task, why }: { task: TaskRow; why: string | undefined }) {
  const risk = archiveRisk(task)
  const merged = task.pr?.lifecycle === "merged"
  const ready = !risk && !why && !task.prChipStale
  return (
    <span className="flex flex-wrap gap-x-2 text-meta">
      {merged && (
        <span className={ready ? "text-success" : "text-muted-foreground"}>
          {t(ready ? "menu.archiveReady" : "menu.archiveMerged")}
        </span>
      )}
      {risk && <span className={task.changes && "added" in task.changes ? "text-warning" : "text-subtle"}>{risk}</span>}
      {why && <span className="text-muted-foreground">{why}</span>}
    </span>
  )
}

export function useArchiveSubmit(model: AppModel, done: () => void) {
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const submit = async (chosen: readonly TaskRow[]) => {
    if (busy || !chosen.length) return
    setBusy(true)
    try {
      const { count, failed } = await archiveBatch(model, new Set(chosen.map((task) => task.id)))
      if (count) toast(count === 1 ? t("menu.archivedOne") : t("menu.archivedMany", { count }))
      if (!failed.length) done()
      else setErrors(failed)
    } finally {
      setBusy(false)
    }
  }
  return { busy, errors, setErrors, submit }
}
