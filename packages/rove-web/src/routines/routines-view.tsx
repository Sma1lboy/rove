import { routineEngineText } from "@sma1lboy/rove-core/automations/automation-engine-core.ts"
import type { Automation, AutomationRun } from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import {
  matchesRoutineFilter,
  routineTriggerSubtitle,
} from "@sma1lboy/rove-core/automations/automation-trigger-core.ts"

import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { Stale, staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { useEffect, useRef, useState } from "react"
import { t } from "../i18n/index.ts"
import { useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import {
  capital,
  projectLabel,
  useCopy,
  useCronTranslate,
  usePageFocus,
  useReload,
  useTaskRepos,
} from "../mods/pages-kit.ts"
import { PendingStarts } from "../new-session/pending-starts.tsx"
import { useEngineIcons, useEnginesVersion } from "../sessions/engine-icons.ts"
import { useNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import { dialog, routineFocus } from "../ui.ts"
import { SectionPending } from "../ui/controls/stale.tsx"
import { RT_BODY, RT_DETAIL } from "../ui/pages/routines.ts"

import { Page, PageEmpty, PageTabs } from "../ui/shell/page-frame.tsx"
import { PG_NOTICE } from "../ui/shell/page.ts"
import { useRoutineActions, useRoutineKeys } from "./routine-actions.tsx"
import { RoutineDetail } from "./routine-detail.tsx"
import { routineEngineEditor } from "./routine-engine-editor.tsx"
import { useSchedulePreview } from "./routine-schedule.tsx"
import { RoutineSheet } from "./routine-sheet.tsx"
import { type RoutinesReply, routineNeedsYou, routineRowLook, whenText, workspaceOf } from "./routines-data.ts"
import { RoutinesDesktopList } from "./routines-list.tsx"
import { RoutinesPhoneList } from "./routines-phone.tsx"

const POLL_MS = 5_000
const NO_ROUTINES: readonly Automation[] = []

type EngineName = { readonly id: string; readonly name: string }

export function RoutinesView({ model }: { model: AppModel }) {
  const { auto, nav } = useCopy()
  const phone = useNarrow()
  const icons = useEngineIcons(model)
  const c = model.client
  const [tick, reload] = useReload(POLL_MS)
  const payload = useStore(model.tasks)
  const taskRepos = useTaskRepos(model)
  const current = useStore(model.selection).taskId
  const focusRepo = workspaceOf(payload?.tasks.find((task) => task.id === current))
  const routines = useRemembered<RoutinesReply>(c, "routine.list", undefined, { cue: tick })
  const reply = routines.value ?? null
  const [modeFilter, setModeFilter] = useState<"all" | "schedule" | "event">("all")
  const [cursorId, setCursorId] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [preview, setPreview] = useState<Readonly<Record<string, boolean>>>({})
  const root = usePageFocus()
  const cronT = useCronTranslate()
  const detail = useRef<HTMLDivElement>(null)

  const enginesVersion = useEnginesVersion()
  const engineNames =
    useRemembered<{ engines: EngineName[] }>(c, "engines.list", { all: true }, { cue: enginesVersion }).value
      ?.engines ?? []

  const listed = reply?.automations ?? NO_ROUTINES
  const shown = (routine: Automation): Automation =>
    preview[routine.id] === undefined || preview[routine.id] === routine.enabled
      ? routine
      : { ...routine, enabled: preview[routine.id] }
  const visible = listed.filter((routine) => matchesRoutineFilter(routine, modeFilter)).map(shown)
  const lastFailure = reply?.lastFailure ?? {}
  const needsYou = (routine: Automation) => routineNeedsYou(reply, routine)
  const sections = [
    { key: "pages.routinesNeedYou", rows: visible.filter(needsYou) },
    { key: "pages.routinesActive", rows: visible.filter((routine) => routine.enabled && !needsYou(routine)) },
    { key: "pages.routinesPaused", rows: visible.filter((routine) => !routine.enabled && !needsYou(routine)) },
  ]
  const rows = sections.flatMap((section) => section.rows)
  const at = Math.max(
    0,
    rows.findIndex((routine) => routine.id === cursorId),
  )
  const selectedShown = rows[at]
  const selected = selectedShown
    ? (listed.find((routine) => routine.id === selectedShown.id) ?? selectedShown)
    : undefined
  useEffect(() => {
    setPreview((now) => {
      let changed = false
      const next = { ...now }
      for (const [id, on] of Object.entries(now)) {
        const routine = listed.find((one) => one.id === id)
        if (!routine || routine.enabled === on) {
          delete next[id]
          changed = true
        }
      }
      return changed ? next : now
    })
  }, [listed])
  useEffect(() => {
    if (cursorId === null && rows[0]) setCursorId(rows[0].id)
  }, [cursorId, rows])
  const setCursor = (index: number) => setCursorId(rows[index]?.id ?? null)
  const needAttention = sections[0]?.rows.length ?? 0

  const [sheet, setSheet] = useState(false)
  const wanted = useStore(routineFocus)
  useEffect(() => {
    if (wanted === null || !reply) return
    if (reply.automations.some((routine) => routine.id === wanted)) {
      setModeFilter("all")
      setCursorId(wanted)
      if (phone) setSheet(true)
    }
    routineFocus.set(null)
  }, [wanted, reply, phone])

  const selectedRuns = useRemembered<{ runs: AutomationRun[] }>(
    c,
    "routine.runs",
    selected ? { id: selected.id } : null,
    {
      cue: tick,
    },
  )
  const zone = useSchedulePreview(c, selected?.schedule).value
  const history = selected ? (selectedRuns.value?.runs ?? (selectedRuns.failed ? null : undefined)) : []
  const runs = history ?? []

  // biome-ignore lint/correctness/useExhaustiveDependencies: the id is the trigger
  useEffect(() => setNotice(null), [selected?.id])
  const list = useRef<HTMLDivElement>(null)
  const [reveal, setReveal] = useState(0)
  const revealed = useRef(0)
  useEffect(() => {
    const panel = detail.current
    const tapped = reveal !== revealed.current
    revealed.current = reveal
    if (tapped && panel && list.current && panel.offsetTop > list.current.offsetTop) {
      panel.scrollIntoView({ block: "start", behavior: "smooth" })
      return
    }
    list.current?.querySelector(`[data-row="${at}"]`)?.scrollIntoView({ block: "nearest" })
  }, [at, reveal])

  const now = Date.now()
  const when = whenText(auto.when, now)
  const titleOf = (taskId: string) => payload?.tasks.find((task) => task.id === taskId)?.label ?? taskId

  const { openRun, toggleEnabled, runNow, createRoutine, editRoutine, requestDelete, saveEngine, reorderEngine } =
    useRoutineActions({
      model,
      auto,
      payload,
      taskRepos,
      focusRepo,
      reply,
      selected,
      busy,
      setBusy,
      setNotice,
      reload,
      select: (routine) => {
        if (!matchesRoutineFilter(routine, modeFilter)) setModeFilter("all")
        setCursorId(routine.id)
      },
    })
  useRoutineKeys({
    rowCount: rows.length,
    at,
    runs,
    latestRunNoTask: auto.latestRunNoTask,
    setCursor,
    setNotice,
    reload,
    createRoutine,
    toggleEnabled,
    runNow,
    requestDelete,
    openRun,
  })

  const engineOf = (routine: Automation) =>
    routineEngineText(routine, (id) => engineNames.find((e) => e.id === id)?.name ?? id, auto.engineDefault)
  const dialogOpen = useStore(dialog) !== null
  const editor =
    selected &&
    routineEngineEditor({
      model,
      routine: selected,
      defaultList: reply?.engineFallback,
      defaultVendor: selected.repo ? reply?.defaultTaskVendor : reply?.directoryVendor,
      engineNames,
      busy: busy === `engine:${selected.id}`,
      save: saveEngine,
      reorder: reorderEngine,
    })
  const repoName = (repo: string | undefined) =>
    repo === undefined
      ? t("rail.noProject")
      : projectLabel(
          repo,
          listed.flatMap((r) => r.repo ?? []),
        )
  const deliveryId = selected?.script
    ? undefined
    : (selected?.target?.taskId ?? (selected?.persistentSession ? selected.sessionTaskId : undefined))
  const delivery = payload?.tasks.some((task) => task.id === deliveryId && !task.deleting) ? deliveryId : undefined
  const detailProps = selected && {
    routine: selected,
    failure: lastFailure[selected.id],
    runs: runs,
    historyNotice: history === null ? t("runLog.failed") : undefined,
    runsPending: history === undefined,
    runsStale: selectedRuns.stale,
    busy: busy === `edit:${selected.id}` || busy === `delete:${selected.id}` || busy === `engine:${selected.id}`,
    project: repoName(selected.repo),
    engine: engineOf(selected)?.full ?? null,
    targetTitle: selected.target ? titleOf(selected.target.taskId) : undefined,
    now: now,
    when: when,
    openRun: openRun,
    onRunNow: () => void runNow(),
    onToggle: async (next: boolean) => {
      const id = selected.id
      try {
        await toggleEnabled(next)
      } finally {
        setPreview((now) => {
          if (!(id in now)) return now
          const { [id]: _, ...rest } = now
          return rest
        })
      }
    },
    onToggleShown: (next: boolean) => {
      const id = selected.id
      setPreview((now) => {
        const routine = listed.find((one) => one.id === id)
        if (!routine || routine.enabled === next) {
          if (!(id in now)) return now
          const { [id]: _, ...rest } = now
          return rest
        }
        return now[id] === next ? now : { ...now, [id]: next }
      })
    },
    onEdit: selected.script ? undefined : editRoutine,
    zone,
    onDelete: requestDelete,
    onOpenDelivery: delivery ? () => openRun(delivery, selected.target?.tabId) : undefined,
    onChangeEngine: () => editor?.change(0),
    engineList: editor?.list,
  }
  const detailNode = detailProps && <RoutineDetail {...detailProps} />
  const triggerSub = (routine: Automation) => routineTriggerSubtitle(routine, cronT)
  const timingLabel = (routine: Automation) =>
    routine.enabled ? (routine.nextRunAt ? when(routine.nextRunAt) : auto.eventModeBadge) : auto.paused
  const modes = [
    { value: "all" as const, label: t("pages.routinesFilterAll") },
    { value: "schedule" as const, label: t("pages.routinesFilterSchedule") },
    { value: "event" as const, label: t("pages.routinesFilterEvent") },
  ]
  const modePicker =
    listed.length > 0 &&
    (phone ? (
      <PageTabs
        label={t("pages.routinesFilter")}
        value={modeFilter}
        tabs={modes.map((mode) => ({ id: mode.value, label: mode.label }))}
        onChange={setModeFilter}
      />
    ) : (
      <Segmented label={t("pages.routinesFilter")} value={modeFilter} picks={modes} onPick={setModeFilter} />
    ))
  const none = visible.length === 0 && (
    <p className="m-0 px-2 narrow:px-0 text-muted-foreground">{t("pages.routinesFilterEmpty")}</p>
  )
  const body = (
    <>
      <PendingStarts client={c} tick={tick} reload={reload} />
      {reply !== null && routines.failed && (
        <SectionPending failed error={routines.error ?? t("runLog.failed")} onRetry={routines.reload} />
      )}

      {reply === null ? (
        <SectionPending failed={routines.failed} error={routines.error} rows={6} row="h-11" onRetry={routines.reload} />
      ) : listed.length === 0 ? (
        <PageEmpty>{auto.empty}</PageEmpty>
      ) : phone ? (
        <Stale stale={routines.stale} className="flex flex-col gap-5">
          {modePicker}
          {none}
          <RoutinesPhoneList
            sections={sections}
            look={(routine) => routineRowLook(reply, routine)}
            icons={icons}
            line2={(routine) => `${capital(triggerSub(routine))} · ${timingLabel(routine)}`}
            engine={(routine) => engineOf(routine)?.short}
            failure={(routine) => (needsYou(routine) ? lastFailure[routine.id] : undefined)}
            when={when}
            onPick={(routine) => {
              setCursorId(routine.id)
              setSheet(true)
            }}
          />
        </Stale>
      ) : (
        <div className={`${RT_BODY} ${staleClass(routines.stale)}`} aria-busy={routines.stale || undefined}>
          <RoutinesDesktopList
            listRef={list}
            header={
              <>
                {modePicker}
                {none}
              </>
            }
            sections={sections}
            rows={rows}
            cursor={at}
            look={(routine) => routineRowLook(reply, routine)}
            lastFailure={lastFailure}
            repoName={repoName}
            triggerSub={triggerSub}
            timingLabel={timingLabel}
            engineShort={(routine) => engineOf(routine)?.short}
            when={when}
            onPick={(index) => {
              setCursor(index)
              setReveal((n) => n + 1)
            }}
          />

          <div className={RT_DETAIL} ref={detail}>
            {detailNode ?? <p className="text-muted-foreground">{auto.noSelection}</p>}
          </div>
        </div>
      )}
      {notice && <p className={`text-muted-foreground ${PG_NOTICE}`}>{notice}</p>}
    </>
  )
  return (
    <Page
      title={nav.automations}
      note={
        needAttention > 0 ? t("pages.routinesNeedYouCount", { count: needAttention, total: rows.length }) : undefined
      }
      primary={{ label: t("pages.newRoutine"), onClick: () => void createRoutine() }}
      rootRef={root}
      fill
      wide
    >
      {body}
      {phone && sheet && !dialogOpen && detailProps && (
        <RoutineSheet {...detailProps} onClose={() => setSheet(false)} />
      )}
    </Page>
  )
}
