import { matchesHelpAction } from "@sma1lboy/rove-client/keys/help-groups.ts"
import { fuzzyMatch } from "@sma1lboy/rove-core/lib/pure/display/fuzzy.ts"
import { prMatches } from "@sma1lboy/rove-core/lib/pure/pr/pr-query.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { DIALOG_BODY } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t, useLocale } from "../i18n/index.ts"
import { useHeldEnter } from "../keys/held-enter.ts"
import { actionDesc, helpText } from "../keys/keymap-text.ts"
import { prefixKey, userKeys } from "../keys/user-keys.ts"
import { type Hit, MIN_CHARS } from "../lib/search-hits.ts"
import { openMachines } from "../machines/machines-dialog.tsx"
import type { AppModel } from "../model.ts"
import { projectNamer } from "../rail/project-namer.ts"
import { projectName } from "../rail/rail.ts"
import { type IssuesSource, issuesSource } from "../review/review-queue.ts"
import { useStore } from "../store.ts"
import { composing } from "../terminal/composer/ime.ts"
import { openTranscriptAt } from "../transcript/transcript-focus.ts"
import { type PageId, closeDialogWithoutRestore, dialog, toast } from "../ui.ts"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { PALETTE_INPUT, PALETTE_LIST, PALETTE_NAME, paletteRow } from "../ui/shell/shell.ts"
import { type Surface, type WebCommand, allCommands, appliesOn, currentSurface } from "./commands.ts"
import { enterWorkspace, openPage, openSessions } from "./layout.ts"
import { HitEntry, SaidNotes, SectionHead, TaskEntry, hitPlace, useConversationHits } from "./palette-search.tsx"
import { scheduleWorkspaceFocus } from "./pane-focus.ts"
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
const MAX_RECENT_TASKS = 5
const WORD_BREAK = /[\s/\-_:.]/

export function paletteMatchScore(query: string, text: string): number {
  const q = query.trim().toLowerCase()
  const s = text.toLowerCase()
  if (!q || !s) return 0
  if (s === q) return 1000
  if (s.startsWith(q)) return 800 - Math.min(s.length - q.length, 100)
  const at = s.indexOf(q)
  if (at > 0) {
    const boundary = WORD_BREAK.test(s[at - 1] ?? "")
    return (boundary ? 650 : 450) - Math.min(at, 100)
  }
  return fuzzyMatch(q, text) ? 100 : 0
}

export function scorePaletteTask(query: string, task: TaskRow, visitRank: number): number {
  const titleScore = Math.max(paletteMatchScore(query, task.label), paletteMatchScore(query, task.title))
  const metaScore = Math.max(paletteMatchScore(query, task.branch), paletteMatchScore(query, projectName(task)))
  const prScore = prMatches(query, [task.pr, ...(task.sessionPrs ?? [])]) ? 900 : 0
  const base = Math.max(titleScore > 0 ? titleScore + 50 : 0, metaScore, prScore)
  if (base === 0) return 0
  const mru = visitRank >= 0 ? Math.max(0, 20 - visitRank) : 0
  return base + mru - (task.archived ? 200 : 0)
}

export function rankPaletteTasks(
  query: string,
  allTasks: readonly TaskRow[],
  visits: readonly { readonly taskId: string }[],
  max = MAX_TASKS,
): { readonly tasks: TaskRow[]; readonly bestScore: number } {
  const q = query.trim()
  const eligible = allTasks.filter((task) => !task.routine && !task.deleting)
  if (q === "") {
    const activeById = new Map(eligible.filter((task) => !task.archived).map((task) => [task.id, task]))
    const picked: TaskRow[] = []
    const seen = new Set<string>()
    for (const visit of visits) {
      if (picked.length >= MAX_RECENT_TASKS) break
      const task = activeById.get(visit.taskId)
      if (!task || seen.has(task.id)) continue
      seen.add(task.id)
      picked.push(task)
    }
    for (const task of activeById.values()) {
      if (picked.length >= MAX_RECENT_TASKS) break
      if (seen.has(task.id)) continue
      seen.add(task.id)
      picked.push(task)
    }
    return { tasks: picked, bestScore: picked.length > 0 ? 1 : 0 }
  }
  const visitOrder = new Map<string, number>()
  visits.forEach((v, i) => {
    if (!visitOrder.has(v.taskId)) visitOrder.set(v.taskId, i)
  })
  const scored = eligible
    .map((task, index) => ({ task, index, score: scorePaletteTask(q, task, visitOrder.get(task.id) ?? -1) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, max)
  return { tasks: scored.map((item) => item.task), bestScore: scored[0]?.score ?? 0 }
}

function PaletteDialog({
  model,
  surface,
  origin,
}: { model: AppModel; surface: Surface | null; origin: HTMLElement | null }) {
  useLocale()
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const restoreFocus = useRef(true)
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
  const visits = useStore(model.visits)
  // biome-ignore lint/correctness/useExhaustiveDependencies: the user's chords moving re-labels the rows
  const rows = useMemo(() => paletteRows(model, surface), [model, surface, keys])
  const q = query.trim()
  const shown = rows
    .filter((row) => matchesHelpAction(query, row.name, row.raw))
    .map((row, index) => ({
      row,
      index,
      score: q === "" ? 0 : Math.max(paletteMatchScore(q, row.name), paletteMatchScore(q, row.raw)),
    }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
  const utilities = [
    { name: t("menu.archiveTitle"), kind: "archive" as const },
    { name: t("machines.manage"), kind: "machines" as const },
  ].filter((entry) => matchesHelpAction(query, entry.name, ""))
  const reportEntries = [{ name: t("settings.feedback.report") }].filter((entry) =>
    matchesHelpAction(query, entry.name, ""),
  )
  const allTasks = useMemo(
    () => [...(payload?.tasks ?? []), ...remote, ...(payload?.archived ?? [])],
    [payload?.tasks, remote, payload?.archived],
  )
  const nameOf = useMemo(() => projectNamer(allTasks), [allTasks])
  const { tasks, bestScore: bestTaskScore } = useMemo(
    () => rankPaletteTasks(query, allTasks, visits),
    [query, allTasks, visits],
  )
  const issuesOn = useStore(model.installedMods).has("issues")
  const pages: { id: PageId; name: string; source?: IssuesSource }[] = [
    { id: "usage" as const, name: t("usage.title") },
    ...(issuesOn ? [{ id: "issues" as const, name: t("reviewQueue.palette"), source: "reviews" as const }] : []),
  ].filter((entry) => q === "" || fuzzyMatch(q, entry.name))
  const said = useConversationHits(model, query)
  const hits = said.kind === "done" ? said.reply.matches : []
  const here = (said.kind === "done" || said.kind === "failed") && said.query === q
  const searching = q.length >= MIN_CHARS && !(here && !("waiting" in said))
  const bestActionScore =
    q === ""
      ? 0
      : Math.max(
          0,
          shown[0]?.score ?? 0,
          ...pages.map((entry) => paletteMatchScore(q, entry.name)),
          ...utilities.map((entry) => paletteMatchScore(q, entry.name)),
          ...reportEntries.map((entry) => paletteMatchScore(q, entry.name)),
        )
  const tasksFirst = tasks.length > 0 && (q === "" || bestTaskScore >= bestActionScore)
  const actionEntries: readonly Entry[] = [
    ...shown.map(({ row }): Entry => ({ kind: "command", row })),
    ...pages.map((entry): Entry => ({ kind: "page", ...entry })),
    ...utilities,
    ...reportEntries.map((entry): Entry => ({ kind: "report", ...entry })),
  ]
  const taskEntries: readonly Entry[] = tasks.map((task): Entry => ({ kind: "task", task }))
  const entries: readonly Entry[] = [
    ...(tasksFirst ? [...taskEntries, ...actionEntries] : [...actionEntries, ...taskEntries]),
    ...hits.map((hit): Entry => ({ kind: "hit", hit })),
  ]
  const index = Math.min(selected, Math.max(0, entries.length - 1))
  const under = useRef<Entry | undefined>(undefined)
  // biome-ignore lint/correctness/useExhaustiveDependencies: only new results move rows under the cursor
  useLayoutEffect(() => {
    const was = under.current
    const now = was?.kind === "hit" ? entries.findIndex((entry) => entry.kind === "hit" && entry.hit === was.hit) : -1
    if (now >= 0) setSelected(now)
  }, [said])
  useLayoutEffect(() => {
    under.current = entries[index]
  })

  useEffect(() => {
    if (index !== hovered.current) list.current?.querySelector(".is-selected")?.scrollIntoView({ block: "nearest" })
    hovered.current = -1
  }, [index])

  const open = (entry: Entry) => {
    restoreFocus.current = false
    if (entry.kind === "machines") {
      openMachines(model)
      return
    }
    closeDialogWithoutRestore()
    if (entry.kind === "archive") return openSessions("", "archived")
    if (entry.kind === "report") {
      origin?.focus()
      reportProblem(model).catch(() => toast(t("settings.feedback.reportFailed"), "error"))
      return
    }
    if (entry.kind === "command") {
      origin?.focus()
      if (entry.row.command.live?.(model) === false) toast(helpText("unavailable"), "error")
      else entry.row.command.run(model)
      return
    }
    if (entry.kind === "page") {
      if (entry.source) issuesSource.set(entry.source)
      openPage(entry.id)
      return
    }
    if (entry.kind === "task") model.select(entry.task.id)
    else model.select(entry.hit.taskId, entry.hit.tabId ?? null)
    enterWorkspace()
    scheduleWorkspaceFocus()
    if (entry.kind === "hit") openTranscriptAt(entry.hit.taskId, entry.hit)
  }

  const chosen = entries[index]
  const waiting = searching && (!chosen || (chosen.kind === "hit" && !here))
  const enter = useHeldEnter(query, waiting, (_, held) => {
    const entry = held ? entries.find((one) => one.kind === "hit") : chosen
    if (entry) open(entry)
  })
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (composing(e)) return
    const n = entries.length
    if (e.key === "ArrowDown") setSelected(n === 0 ? 0 : (index + 1) % n)
    else if (e.key === "ArrowUp") setSelected(n === 0 ? 0 : (index - 1 + n) % n)
    else if (e.key === "Enter") enter()
    else return
    e.preventDefault()
  }

  const extra = tasks.length > 0 || (q !== "" && q.length >= MIN_CHARS)
  let at = 0
  const next = () => at++
  const renderActions = () => (
    <>
      {extra && actionEntries.length > 0 && <SectionHead>{t("search.commands")}</SectionHead>}
      {shown.map(({ row }) => {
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
            <span className={PALETTE_NAME}>{row.name}</span>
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
            <span className={PALETTE_NAME}>{entry.name}</span>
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
            <span className={PALETTE_NAME}>{entry.name}</span>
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
            <span className={PALETTE_NAME}>{entry.name}</span>
          </Button>
        )
      })}
    </>
  )
  const renderTasks = () => (
    <>
      {tasks.length > 0 && <SectionHead>{t("search.tasks")}</SectionHead>}
      {tasks.map((task) => {
        const i = next()
        return (
          <TaskEntry
            key={task.id}
            id={rowId(i)}
            task={task}
            repo={task.archived ? t("search.archived", { repo: nameOf(task) }) : nameOf(task)}
            selected={i === index}
            onHover={() => hover(i)}
            onOpen={() => open({ kind: "task", task })}
          />
        )
      })}
    </>
  )
  return (
    <DialogShell title={helpText("palette")} wide keeps restoreFocus={restoreFocus}>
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
          style={{ maxHeight: `${Math.max(18, VISIBLE_ROWS) * 1.9}em` }}
        >
          {entries.length === 0 && !searching && <p className="text-muted-foreground">{helpText("noResults")}</p>}
          {tasksFirst ? (
            <>
              {renderTasks()}
              {renderActions()}
            </>
          ) : (
            <>
              {renderActions()}
              {renderTasks()}
            </>
          )}
          {said.kind !== "idle" && <SectionHead>{t("search.inConversations")}</SectionHead>}
          {hits.map((hit) => {
            const i = next()
            const task = allTasks.find((row) => row.id === hit.taskId)
            return (
              <HitEntry
                key={`${hit.taskId}:${hit.tabId ?? ""}:${hit.at}:${i}`}
                id={rowId(i)}
                hit={hit}
                place={hitPlace(hit, task, task && nameOf(task))}
                query={said.kind === "done" ? said.query : ""}
                selected={i === index}
                onHover={() => hover(i)}
                onOpen={() => open({ kind: "hit", hit })}
              />
            )
          })}
          <SaidNotes
            said={said}
            none={hits.length === 0}
            unread={said.kind === "done" ? said.reply.skipped.length : 0}
          />
        </div>
        <p className="keys-only text-muted-foreground">{helpText("run")}</p>
      </div>
    </DialogShell>
  )
}
