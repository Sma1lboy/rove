import {
  buildEventTriggerFromDraft,
  draftTriggerMode,
} from "@sma1lboy/rove-core/automations/automation-composer-core.ts"
import { routineEngineText } from "@sma1lboy/rove-core/automations/automation-engine-core.ts"
import type { Automation } from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import {
  matchesRoutineFilter,
  routineTriggerSubtitle,
} from "@sma1lboy/rove-core/automations/automation-trigger-core.ts"
import { useEffect, useRef, useState } from "react"
import { ConfirmDialog } from "./dialogs.tsx"
import { useEngineIcons, useEnginesVersion } from "./engine-icons.ts"
import { t } from "./i18n/index.ts"
import { useNarrow } from "./layout.ts"
import type { AppModel } from "./model.ts"
import {
  errorMessage,
  fill,
  mergeRepos,
  projectLabel,
  useCopy,
  useCronTranslate,
  usePageFocus,
  usePageKeys,
  useReload,
  useSelectedRepo,
  useTaskRepos,
} from "./pages-kit.ts"
import { PendingStarts } from "./pending-starts.tsx"
import { lastReply, requestRemembered } from "./remembered.ts"
import { RoutineRecovery } from "./routine-alert.tsx"
import { RoutineComposer } from "./routine-composer.tsx"
import { RoutineDetail } from "./routine-detail.tsx"
import { routineEngineEditor } from "./routine-engine-editor.tsx"
import { useRoutineRuns } from "./routine-run-log.tsx"
import { RoutineSheet } from "./routine-sheet.tsx"
import { type RoutinesReply, routineNeedsYou, whenText } from "./routines-data.ts"
import { RoutinesDesktopList } from "./routines-list.tsx"
import { RoutinesPhoneList } from "./routines-phone.tsx"
import { useStore } from "./store.ts"
import { dialog, page, routineFocus, toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { PAGE, PAGE_TITLE, PG_ACTIONS, PG_LIST, PG_NOTICE, PG_TOP } from "./ui/page.ts"
import { PhonePage } from "./ui/phone.tsx"
import { RT_BODY, RT_DETAIL, RT_PAGE } from "./ui/routines.ts"
import { Segmented } from "./ui/segmented.tsx"

const POLL_MS = 5_000

type EngineName = { readonly id: string; readonly name: string }

export function RoutinesView({ model }: { model: AppModel }) {
  const { auto, common, nav } = useCopy()
  const phone = useNarrow()
  const icons = useEngineIcons(model)
  const c = model.client
  const [tick, reload] = useReload(POLL_MS)
  const payload = useStore(model.tasks)
  const taskRepos = useTaskRepos(model)
  const focusRepo = useSelectedRepo(model)
  const wanted = useStore(routineFocus)
  const [reply, setReply] = useState<RoutinesReply | null>(() =>
    wanted ? null : (lastReply<RoutinesReply>(c, "routine.list") ?? null),
  )
  const [modeFilter, setModeFilter] = useState<"all" | "schedule" | "event">("all")
  const [cursorId, setCursorId] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const root = usePageFocus()
  const cronT = useCronTranslate()
  const detail = useRef<HTMLDivElement>(null)

  // biome-ignore lint/correctness/useExhaustiveDependencies: tick is a trigger the body doesn't read
  useEffect(() => {
    let live = true
    requestRemembered<RoutinesReply>(c, "routine.list")
      .then((res) => live && setReply(res))
      .catch(() => live && setReply((prev) => prev ?? { automations: [], keepsDaemonAlive: false }))
    return () => {
      live = false
    }
  }, [c, tick])

  const enginesVersion = useEnginesVersion()
  const [engineNames, setEngineNames] = useState<readonly EngineName[]>(
    () => lastReply<{ engines: EngineName[] }>(c, "engines.list", { all: true })?.engines ?? [],
  )
  // biome-ignore lint/correctness/useExhaustiveDependencies: enginesVersion only signals a refetch
  useEffect(
    () =>
      c.onOpen(() => {
        requestRemembered<{ engines: EngineName[] }>(c, "engines.list", { all: true })
          .then((res) => setEngineNames(res.engines))
          .catch(() => {})
      }),
    [c, enginesVersion],
  )

  const listed = reply?.automations ?? []
  const visible = listed.filter((routine) => matchesRoutineFilter(routine, modeFilter))
  const lastRunStatus = reply?.lastRunStatus ?? {}
  const lastFailure = reply?.lastFailure ?? {}
  const needsYou = (routine: Automation) => routineNeedsYou(reply, routine.id)
  const sections = [
    { key: "pages.routinesNeedYou", rows: visible.filter(needsYou) },
    { key: "pages.routinesActive", rows: visible.filter((routine) => routine.enabled && !needsYou(routine)) },
    { key: "pages.routinesPaused", rows: visible.filter((routine) => !routine.enabled && !needsYou(routine)) },
  ]
  const rows = sections.flatMap((section) => section.rows)
  const index = rows.findIndex((routine) => routine.id === (wanted ?? cursorId))
  const at = wanted ? index : Math.max(0, index)
  const selected = rows[at]
  const pick = (id: string | null) => {
    routineFocus.set(null)
    setCursorId(id)
  }
  const setCursor = (index: number) => pick(rows[index]?.id ?? null)
  const needAttention = sections[0]?.rows.length ?? 0
  const selectedRuns = useRoutineRuns(c, selected ? [selected.id] : [], tick)
  const [sheet, setSheet] = useState(false)
  const runs = selected ? (selectedRuns[selected.id] ?? []) : []

  // biome-ignore lint/correctness/useExhaustiveDependencies: the id is the trigger
  useEffect(() => setNotice(null), [selected?.id])
  const list = useRef<HTMLDivElement>(null)
  const [reveal, setReveal] = useState(0)
  const revealed = useRef(0)
  useEffect(() => {
    if (!wanted) return
    setModeFilter("all")
  }, [wanted])
  const linked = selected?.id === wanted ? wanted : null
  useEffect(() => {
    if (!linked) return
    setSheet(phone)
    setReveal((n) => n + 1)
  }, [linked, phone])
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
  const openRun = (taskId: string) => {
    page.set(null)
    model.select(taskId)
  }

  const fail = (template: string, name: string, err: unknown) =>
    toast(fill(template, { name, error: errorMessage(err) }), "error")

  const toggleEnabled = async () => {
    if (!selected || busy) return
    setBusy(selected.id)
    try {
      await c.request("routine.setEnabled", { id: selected.id, enabled: !selected.enabled })
      reload()
    } catch (err) {
      fail(selected.enabled ? auto.disableFailed : auto.enableFailed, selected.name, err)
    } finally {
      setBusy(null)
    }
  }

  const runNow = async () => {
    if (!selected || busy) return
    setBusy(selected.id)
    setNotice(fill(auto.running, { name: selected.name }))
    try {
      const res = await c.request<{ status: string }>("routine.runNow", { id: selected.id })
      setNotice(fill(auto.ranWith, { name: selected.name, status: res.status }))
      reload()
    } catch (err) {
      fail(auto.runFailed, selected.name, err)
    } finally {
      setBusy(null)
    }
  }

  const createRoutine = async () => {
    if (busy) return
    const saved = await c
      .request<{ repos: string[] }>("repos.list")
      .then((res) => res.repos)
      .catch((): string[] => [])
    const repos = mergeRepos(saved, taskRepos)
    dialog.set(
      <RoutineComposer
        repos={repos}
        tasks={(payload?.tasks ?? [])
          .filter((task) => !task.deleting)
          .map((task) => ({ id: task.id, title: task.label, repo: task.repo }))}
        defaultRepo={focusRepo}
        onSubmit={(draft) => {
          void (async () => {
            setBusy("new")
            try {
              const mode = draftTriggerMode(draft)
              const trigger =
                mode === "event" ? buildEventTriggerFromDraft(draft.eventKind ?? "ci_failed", draft.eventFilter) : null
              await c.request("routine.create", {
                ...(draft.repo === null ? {} : { repo: draft.repo }),
                name: draft.name,
                prompt: draft.prompt,
                ...(trigger
                  ? {
                      event: trigger.kind,
                      ...(trigger.filter?.branch ? { eventBranch: trigger.filter.branch } : {}),
                      ...(trigger.filter?.event ? { eventName: trigger.filter.event } : {}),
                      ...(trigger.filter?.action ? { eventAction: trigger.filter.action } : {}),
                    }
                  : { schedule: draft.schedule }),
                ...(draft.target ? { targetTask: draft.target.taskId, targetTab: draft.target.tabId } : {}),
              })
              reload()
            } catch (err) {
              toast(fill(auto.createFailed, { error: errorMessage(err) }), "error")
            } finally {
              setBusy(null)
            }
          })()
        }}
      />,
    )
  }

  const requestDelete = () => {
    if (!selected || busy) return
    const routine = selected
    dialog.set(
      <ConfirmDialog
        title={auto.deleteTitle}
        body={fill(auto.deleteBody, { name: routine.name })}
        confirmLabel={auto.deleteButton}
        onConfirm={async () => {
          setBusy(routine.id)
          try {
            await c.request("routine.delete", { id: routine.id })
            reload()
          } catch (err) {
            fail(auto.deleteFailed, routine.name, err)
          } finally {
            setBusy(null)
          }
        }}
      />,
    )
  }

  usePageKeys((e) => {
    if (e.ctrlKey) {
      if (e.key !== "c") return false
      page.set(null)
      return true
    }
    switch (e.key) {
      case "Escape":
      case "q":
        page.set(null)
        return true
      case "j":
      case "ArrowDown":
        setCursor(Math.min(rows.length - 1, at + 1))
        return true
      case "k":
      case "ArrowUp":
        setCursor(Math.max(0, at - 1))
        return true
      case "n":
        void createRoutine()
        return true
      case "r":
        reload()
        return true
      case "e":
        void toggleEnabled()
        return true
      case "s":
        void runNow()
        return true
      case "d":
        requestDelete()
        return true
      case "Enter": {
        const taskId = runs[0]?.taskId
        if (taskId) openRun(taskId)
        else if (runs.length > 0) setNotice(auto.latestRunNoTask)
        return true
      }
      default:
        return false
    }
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
      busy: busy === selected.id,
      save: async (fields) => {
        setBusy(selected.id)
        try {
          const { automation } = await c.request<{ automation: Automation }>("routine.setEngine", {
            id: selected.id,
            ...fields,
          })
          setReply((old) =>
            old ? { ...old, automations: old.automations.map((a) => (a.id === selected.id ? automation : a)) } : old,
          )
          reload()
        } finally {
          setBusy(null)
        }
      },
    })
  const repoName = (repo: string | undefined) =>
    repo === undefined
      ? t("rail.noProject")
      : projectLabel(
          repo,
          listed.flatMap((r) => r.repo ?? []),
        )
  const targetTitle = selected?.target ? titleOf(selected.target.taskId) : undefined
  const detailProps = selected && {
    routine: selected,
    runs: runs,
    busy: busy === selected.id,
    project: repoName(selected.repo),
    engine: engineOf(selected)?.full ?? null,
    targetTitle,
    recovery: linked && <RoutineRecovery routine={selected} last={runs[0]} targetTitle={targetTitle} />,
    now: now,
    when: when,
    openRun: openRun,
    onRunNow: () => void runNow(),
    onToggle: () => void toggleEnabled(),
    onDelete: requestDelete,
    onChangeEngine: () => editor?.change(0),
    engineList: editor?.list,
  }
  const detailNode = detailProps && <RoutineDetail {...detailProps} />
  const triggerSub = (routine: Automation) => routineTriggerSubtitle(routine, cronT)
  const timingLabel = (routine: Automation) =>
    routine.enabled ? (routine.nextRunAt ? when(routine.nextRunAt) : auto.eventModeBadge) : auto.paused
  const modePicker = listed.length > 0 && (
    <Segmented
      label={t("pages.routinesFilter")}
      value={modeFilter}
      picks={[
        { value: "all" as const, label: t("pages.routinesFilterAll") },
        { value: "schedule" as const, label: t("pages.routinesFilterSchedule") },
        { value: "event" as const, label: t("pages.routinesFilterEvent") },
      ]}
      onPick={(filter) => {
        if (wanted) {
          pick(wanted)
          setSheet(false)
        }
        setModeFilter(filter)
      }}
    />
  )
  const body = (
    <>
      <PendingStarts client={c} tick={tick} reload={reload} />

      {wanted && reply && !selected && <output className="text-warning">{t("pages.routineUnavailable")}</output>}
      {reply === null ? (
        <p className="text-muted">{common.loading}</p>
      ) : listed.length === 0 ? (
        <div className={PG_LIST}>
          <p className="text-muted">{auto.empty}</p>
          <p className="keys-only">{auto.emptyHint}</p>
        </div>
      ) : phone ? (
        <>
          <div className="mb-2">{modePicker}</div>
          <RoutinesPhoneList
            sections={sections}
            lastRunStatus={lastRunStatus}
            icons={icons}
            line2={(routine) => `${triggerSub(routine)} · ${timingLabel(routine)}`}
            engine={(routine) => engineOf(routine)?.short}
            onPick={(routine) => {
              pick(routine.id)
              setSheet(true)
            }}
          />
        </>
      ) : (
        <div className={RT_BODY}>
          <RoutinesDesktopList
            listRef={list}
            header={modePicker}
            sections={sections}
            rows={rows}
            cursor={at}
            lastRunStatus={lastRunStatus}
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
            {detailNode ?? <p className="text-muted">{auto.noSelection}</p>}
          </div>
        </div>
      )}
      {notice && <p className={`text-muted ${PG_NOTICE}`}>{notice}</p>}
    </>
  )
  if (phone)
    return (
      <PhonePage
        title={nav.automations}
        rootRef={root}
        note={
          needAttention > 0
            ? fill(t("pages.routinesNeedYouCount"), { count: String(needAttention), total: String(rows.length) })
            : undefined
        }
        primary={{ label: t("pages.newRoutine"), onClick: () => void createRoutine() }}
      >
        {body}
        {sheet && !dialogOpen && detailProps && (
          <RoutineSheet
            {...detailProps}
            onClose={() => {
              pick(detailProps.routine.id)
              setSheet(false)
            }}
          />
        )}
      </PhonePage>
    )
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: the page takes the TUI page keys while focused
    <div className={`${PAGE} ${RT_PAGE}`} tabIndex={0} ref={root}>
      <div className={PG_TOP}>
        <h1 className={PAGE_TITLE}>{t("pages.routinesTitle")}</h1>
        <span className={PG_ACTIONS}>
          {needAttention > 0 && (
            <span className="text-error">
              {fill(t("pages.routinesNeedYouCount"), { count: String(needAttention), total: String(rows.length) })}
            </span>
          )}
          <Button variant="filled" onClick={() => void createRoutine()}>
            {t("pages.routineNew")}
          </Button>
        </span>
      </div>

      {body}
    </div>
  )
}
