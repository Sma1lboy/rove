import { matchesHelpAction } from "@sma1lboy/rove-client/keys/help-groups.ts"
import { fuzzyMatch } from "@sma1lboy/rove-core/lib/fuzzy.ts"
import { useEffect, useId, useMemo, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t, useLocale } from "../i18n/index.ts"
import { actionDesc, helpText } from "../keys/keymap-text.ts"
import { prefixKey, userKeys } from "../keys/user-keys.ts"
import { type Hit, MIN_CHARS } from "../lib/search-hits.ts"
import { openMachines } from "../machines/machines-dialog.tsx"
import { e2bReady, useMachines } from "../machines/machines-view.tsx"
import type { AppModel } from "../model.ts"
import { openArchive } from "../rail/rail-archive.tsx"
import { projectName } from "../rail/rail.ts"
import { type IssuesSource, issuesSource } from "../review/review-queue.ts"
import { archiveFlow } from "../sessions/task-flows.tsx"
import { useStore } from "../store.ts"
import { composing } from "../terminal/composer/ime.ts"
import { openTranscriptAt } from "../transcript/transcript-focus.ts"
import { type PageId, closeDialog, dialog, toast } from "../ui.ts"
import { Button } from "../ui/button.tsx"
import { DialogShell } from "../ui/dialogs.tsx"
import { DIALOG_BODY } from "../ui/overlay.ts"
import { PALETTE_INPUT, PALETTE_LIST, PALETTE_NAME, paletteRow } from "../ui/shell.ts"
import { type Surface, type WebCommand, allCommands, appliesOn, currentSurface } from "./commands.ts"
import { enterWorkspace, openPage } from "./layout.ts"
import { HitEntry, Note, SectionHead, TaskEntry, useConversationHits } from "./palette-search.tsx"
import { reportProblem } from "./report-problem.ts"

const VISIBLE_ROWS = 10

interface PaletteRow {
  readonly command: WebCommand
  readonly name: string
  readonly raw: string
}

type Entry =
  | { readonly kind: "command"; readonly row: PaletteRow }
  | { readonly kind: "page"; readonly id: PageId; readonly name: string; readonly source?: IssuesSource }
  | { readonly kind: "task"; readonly task: TaskRow }
  | { readonly kind: "hit"; readonly hit: Hit }
  | { readonly kind: "archive"; readonly name: string }
  | { readonly kind: "machines"; readonly name: string }
  | { readonly kind: "report"; readonly name: string }

export function paletteRows(model: AppModel, surface: Surface | null): PaletteRow[] {
  const rank = (command: WebCommand): number => (command.surface === surface ? 0 : command.surface ? 1 : 2)
  const live = allCommands().filter((command) => appliesOn(command, surface) && command.live?.(model) !== false)
  const ordered = live
    .map((command, index) => ({ command, index }))
    .sort(
      (a, b) =>
        rank(a.command) - rank(b.command) || Number(a.command.prefix) - Number(b.command.prefix) || a.index - b.index,
    )
  const seen = new Set<string>()
  const rows: PaletteRow[] = []
  for (const { command } of ordered) {
    const key = command.chords[0]
    if (!key || command.id === "palette.open" || seen.has(command.id)) continue
    seen.add(command.id)
    rows.push({
      command,
      name: actionDesc(command.id),
      raw: command.prefix ? `${prefixKey()} + ${key}` : key,
    })
  }
  return rows
}

export function openPalette(model: AppModel): void {
  const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null
  dialog.set(<PaletteDialog model={model} surface={currentSurface()} origin={origin} />)
}

const MAX_TASKS = 8

function PaletteDialog({
  model,
  surface,
  origin,
}: { model: AppModel; surface: Surface | null; origin: HTMLElement | null }) {
  useLocale()
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const listId = useId()
  const rowId = (i: number) => `${listId}-${i}`
  const hovered = useRef(-1)
  const hover = (i: number) => {
    hovered.current = i
    setSelected(i)
  }
  const keys = useStore(userKeys)
  const payload = useStore(model.tasks)
  const remote = useStore(model.remote)
  // biome-ignore lint/correctness/useExhaustiveDependencies: the user's chords moving re-labels the rows
  const rows = useMemo(() => paletteRows(model, surface), [model, surface, keys])
  const shown = rows.filter((row) => matchesHelpAction(query, row.name, row.raw))
  const machines = useMachines(model)
  const utilities = [
    { name: t("menu.archiveTitle"), kind: "archive" as const },
    ...(machines.length > 0 || e2bReady(model) ? [{ name: t("machines.title"), kind: "machines" as const }] : []),
  ].filter((entry) => matchesHelpAction(query, entry.name, ""))
  const reportEntries = [{ name: t("settings.feedback.report") }].filter((entry) =>
    matchesHelpAction(query, entry.name, ""),
  )
  const q = query.trim()
  const tasks =
    q === ""
      ? []
      : [...(payload?.tasks ?? []), ...remote, ...(payload?.archived ?? [])]
          .filter(
            (task) =>
              !task.routine &&
              !task.deleting &&
              [task.label, task.title, task.branch, projectName(task)].some(
                (field) => field !== "" && fuzzyMatch(q, field),
              ),
          )
          .slice(0, MAX_TASKS)
  const issuesOn = useStore(model.installedMods).has("issues")
  const pages: { id: PageId; name: string; source?: IssuesSource }[] = [
    { id: "usage" as const, name: t("usage.title") },
    ...(issuesOn ? [{ id: "issues" as const, name: t("reviewQueue.palette"), source: "reviews" as const }] : []),
  ].filter((entry) => q === "" || fuzzyMatch(q, entry.name))
  const said = useConversationHits(model, query)
  const hits = said.kind === "done" ? said.reply.matches : []
  const entries: readonly Entry[] = [
    ...shown.map((row): Entry => ({ kind: "command", row })),
    ...pages.map((entry): Entry => ({ kind: "page", ...entry })),
    ...utilities,
    ...reportEntries.map((entry): Entry => ({ kind: "report", ...entry })),
    ...tasks.map((task): Entry => ({ kind: "task", task })),
    ...hits.map((hit): Entry => ({ kind: "hit", hit })),
  ]
  const index = Math.min(selected, Math.max(0, entries.length - 1))

  useEffect(() => () => origin?.focus(), [origin])
  useEffect(() => {
    if (index !== hovered.current) list.current?.querySelector(".is-selected")?.scrollIntoView({ block: "nearest" })
    hovered.current = -1
  }, [index])

  const open = (entry: Entry) => {
    if (entry.kind === "archive") return openArchive(model, [])
    if (entry.kind === "machines") {
      openMachines(model)
      return
    }
    closeDialog()
    origin?.focus()
    if (entry.kind === "report") {
      reportProblem(model).catch(() => toast(t("settings.feedback.reportFailed"), "error"))
      return
    }
    if (entry.kind === "command") {
      if (entry.row.command.live?.(model) === false) toast(helpText("unavailable"), "error")
      else entry.row.command.run(model)
      return
    }
    if (entry.kind === "page") {
      if (entry.source) issuesSource.set(entry.source)
      openPage(entry.id)
      return
    }
    if (entry.kind === "task" && entry.task.archived) void archiveFlow(model, entry.task)
    if (entry.kind === "task") model.select(entry.task.id)
    else model.select(entry.hit.taskId, entry.hit.tabId ?? null)
    enterWorkspace()
    if (entry.kind === "hit") openTranscriptAt(entry.hit.taskId, entry.hit)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (composing(e)) return
    const n = entries.length
    if (e.key === "ArrowDown") setSelected(n === 0 ? 0 : (index + 1) % n)
    else if (e.key === "ArrowUp") setSelected(n === 0 ? 0 : (index - 1 + n) % n)
    else if (e.key === "Enter") {
      const entry = entries[index]
      if (entry) open(entry)
    } else return
    e.preventDefault()
  }

  const extra = q !== "" && (tasks.length > 0 || q.length >= MIN_CHARS)
  let at = 0
  const next = () => at++
  return (
    <DialogShell title={helpText("palette")} wide>
      <div className={`${DIALOG_BODY} palette`} onKeyDown={onKeyDown}>
        <input
          className={PALETTE_INPUT}
          // biome-ignore lint/a11y/noAutofocus: the palette's only field
          autoFocus
          spellCheck={false}
          value={query}
          placeholder={helpText("search")}
          aria-autocomplete="list"
          aria-controls={listId}
          aria-activedescendant={entries.length > 0 ? rowId(index) : undefined}
          onChange={(e) => {
            setQuery(e.target.value)
            setSelected(0)
          }}
        />
        <div
          id={listId}
          className={PALETTE_LIST}
          ref={list}
          style={{ maxHeight: `${(extra ? 18 : VISIBLE_ROWS) * 1.9}em` }}
        >
          {entries.length === 0 && said.kind !== "searching" && (
            <p className="text-muted-foreground">{helpText("noResults")}</p>
          )}
          {extra && shown.length > 0 && <SectionHead>{t("search.commands")}</SectionHead>}
          {shown.map((row) => {
            const i = next()
            return (
              <button
                type="button"
                key={row.command.id}
                id={rowId(i)}
                className={paletteRow(i === index)}
                title={row.name}
                onMouseEnter={() => hover(i)}
                onClick={() => open({ kind: "command", row })}
              >
                <span className={PALETTE_NAME}>{`${i === index ? "› " : "  "}${row.name}`}</span>
              </button>
            )
          })}
          {pages.map((entry) => {
            const i = next()
            return (
              <Button
                variant="row"
                key={entry.id}
                id={rowId(i)}
                className={paletteRow(i === index)}
                title={entry.name}
                onMouseEnter={() => hover(i)}
                onClick={() => open({ kind: "page", ...entry })}
              >
                <span className={PALETTE_NAME}>{`${i === index ? "› " : "  "}${entry.name}`}</span>
              </Button>
            )
          })}
          {utilities.map((entry) => {
            const i = next()
            return (
              <Button
                variant="row"
                key={entry.kind}
                id={rowId(i)}
                className={paletteRow(i === index)}
                title={entry.name}
                onMouseEnter={() => hover(i)}
                onClick={() => open(entry)}
              >
                <span className={PALETTE_NAME}>{`${i === index ? "› " : "  "}${entry.name}`}</span>
              </Button>
            )
          })}
          {reportEntries.map((entry) => {
            const i = next()
            return (
              <Button
                variant="row"
                key="report"
                id={rowId(i)}
                className={paletteRow(i === index)}
                title={entry.name}
                onMouseEnter={() => hover(i)}
                onClick={() => open({ kind: "report", ...entry })}
              >
                <span className={PALETTE_NAME}>{`${i === index ? "› " : "  "}${entry.name}`}</span>
              </Button>
            )
          })}
          {tasks.length > 0 && <SectionHead>{t("search.tasks")}</SectionHead>}
          {tasks.map((task) => {
            const i = next()
            return (
              <TaskEntry
                key={task.id}
                id={rowId(i)}
                title={task.label}
                repo={task.archived ? t("search.archived", { repo: projectName(task) }) : projectName(task)}
                selected={i === index}
                onHover={() => hover(i)}
                onOpen={() => open({ kind: "task", task })}
              />
            )
          })}
          {said.kind !== "idle" && <SectionHead>{t("search.inConversations")}</SectionHead>}
          {said.kind === "searching" && <Note>{t("search.searching")}</Note>}
          {said.kind === "failed" && <Note error>{said.message}</Note>}
          {said.kind === "done" && hits.length === 0 && <Note>{t("search.none", { query: said.query })}</Note>}
          {hits.map((hit) => {
            const i = next()
            return (
              <HitEntry
                key={`${hit.taskId}:${hit.tabId ?? ""}:${hit.at}:${i}`}
                id={rowId(i)}
                hit={hit}
                query={said.kind === "done" ? said.query : ""}
                selected={i === index}
                onHover={() => hover(i)}
                onOpen={() => open({ kind: "hit", hit })}
              />
            )
          })}
          {said.kind === "done" && said.reply.truncated && <Note>{t("search.truncated")}</Note>}
          {said.kind === "done" && said.reply.skipped.length > 0 && (
            <Note>{t("search.skipped", { count: said.reply.skipped.length })}</Note>
          )}
        </div>
        <p className="keys-only text-muted-foreground">{helpText("run")}</p>
      </div>
    </DialogShell>
  )
}
