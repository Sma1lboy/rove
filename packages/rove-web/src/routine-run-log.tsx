import { type AutomationRun, routineRunResponseState } from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import { useEffect, useState } from "react"
import type { BridgeClient } from "./bridge.ts"
import { t, useLocale } from "./i18n/index.ts"
import { fill, useCopy } from "./pages-kit.ts"
import { lastReply, requestRemembered } from "./remembered.ts"
import {
  OUTCOMES,
  type Outcome,
  SOURCES,
  filterRuns,
  formatDuration,
  groupRuns,
  runDurationMs,
} from "./routine-run-log.ts"
import { runErrorText } from "./routine-run-text.ts"
import { routineLook } from "./routines-data.ts"
import { RT_GROW, RT_RUN, RT_RUN_COUNT, RT_RUN_ERROR, RT_RUN_LINE, RT_RUN_OPEN } from "./ui/routines.ts"
import { Segmented } from "./ui/segmented.tsx"
import { LookDots } from "./ui/status-dots.tsx"
import { KICKER } from "./ui/text.ts"

const SHOWN = 30

type RunsByRoutine = Readonly<Record<string, readonly AutomationRun[] | null>>

export function useRoutineRuns(c: BridgeClient, ids: readonly string[], tick: number): RunsByRoutine {
  const key = ids.join("\0")
  const [runs, setRuns] = useState<RunsByRoutine>(() =>
    Object.fromEntries(
      ids.flatMap((id) => {
        const cached = lastReply<{ runs: AutomationRun[] }>(c, "routine.runs", { id })?.runs
        return cached ? [[id, cached]] : []
      }),
    ),
  )
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for `ids`; tick is a trigger
  useEffect(() => {
    let live = true
    for (const id of ids) {
      requestRemembered<{ runs: AutomationRun[] }>(c, "routine.runs", { id })
        .then((res) => live && setRuns((prev) => ({ ...prev, [id]: res.runs })))
        .catch(() => live && setRuns((prev) => ({ ...prev, [id]: prev[id] ?? null })))
    }
    return () => {
      live = false
    }
  }, [c, key, tick])
  return runs
}

export function useRunStatusText(): (run: AutomationRun) => string {
  useLocale()
  const { auto } = useCopy()
  return (run) => {
    if (run.status === "skipped_blocked") {
      const reason = run.blocked?.reason
      return reason
        ? fill(t("runLog.blockedRun"), { reason: t(`runLog.blocked.${reason}`) })
        : t("runLog.outcome.blocked")
    }
    return (auto.runStatus as Record<string, string>)[run.status] ?? run.status
  }
}

export function runEngineLabel(run: AutomationRun) {
  const reason =
    run.engineSwitch === "quota"
      ? t("pages.routineQuotaSwitch")
      : run.engineSwitch === "startup"
        ? t("pages.routineStartupSwitch")
        : run.engineSwitch === "recovered"
          ? t("pages.routineRecovered")
          : undefined
  return [reason, run.engine, run.engineModel].filter(Boolean).join(" · ")
}
export function RunLog(props: {
  runs: readonly AutomationRun[]
  now: number
  when: (iso: string | undefined) => string
  openRun: (taskId: string, tabId?: string) => void
  notice?: string
}) {
  useLocale()
  const { auto } = useCopy()
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const shown = filterRuns(props.runs, outcome)
  const statusText = useRunStatusText()
  return (
    <>
      <h2 className={`${KICKER} text-muted`}>{t("runLog.title")}</h2>
      <div>
        <Segmented
          label={t("runLog.title")}
          value={outcome ?? "all"}
          picks={[
            { value: "all" as const, label: t("runLog.all") },
            ...OUTCOMES.map((o) => ({ value: o, label: t(`runLog.outcome.${o}`) })),
          ]}
          onPick={(next) => setOutcome(next === "all" ? null : next)}
        />
      </div>
      {shown.length === 0 ? (
        <p className="text-muted">{props.notice ?? (props.runs.length === 0 ? auto.noRuns : t("runLog.empty"))}</p>
      ) : (
        groupRuns(shown.slice(0, SHOWN)).map(({ runs }) => {
          const run = runs[0] as AutomationRun
          const oldest = runs.at(-1) as AutomationRun
          const state = routineRunResponseState(run, props.now)
          const note =
            state === "awaiting" ? `, ${auto.responseAwaiting}` : state === "missing" ? `, ${auto.responseMissing}` : ""
          const duration = runDurationMs(run)
          const numbers = runs.length > 1 ? `#${run.runNumber}–${oldest.runNumber}` : `#${run.runNumber}`
          const line = (
            <>
              <LookDots look={routineLook(run.status, true)} />
              <span className={RT_GROW} title={run.event}>
                {`${statusText(run)}${run.tabId ? `, ${run.tabId}` : ""}${run.event ? ` · ${run.event}` : ""}${note}`}
                {runs.length > 1 && <span className={RT_RUN_COUNT}>{`×${runs.length}`}</span>}
              </span>
              <span className="font-mono text-subtle">{numbers}</span>
              <span className="text-subtle">{t(`runLog.source.${SOURCES[run.trigger]}`)}</span>
              {duration !== null && <span className="text-muted">{formatDuration(duration)}</span>}
              <span className="text-muted">{props.when(run.at)}</span>
            </>
          )
          const error = run.error ? runErrorText(run.error) : null
          const taskId = run.taskId
          return (
            <div key={run.id} className={RT_RUN}>
              {taskId ? (
                <button
                  type="button"
                  data-run-link=""
                  className={RT_RUN_OPEN}
                  onClick={() => props.openRun(taskId, run.tabId)}
                >
                  {line}
                </button>
              ) : (
                <span className={RT_RUN_LINE}>{line}</span>
              )}
              {run.engine && <div className="pl-5 text-muted wrap-anywhere">{runEngineLabel(run)}</div>}
              {error && (
                <details className={RT_RUN_ERROR}>
                  <summary>{error.summary}</summary>
                  <pre className="font-mono">{error.full}</pre>
                </details>
              )}
            </div>
          )
        })
      )}
      {shown.length > SHOWN && <p className="text-muted">{t("runLog.more", { count: shown.length - SHOWN })}</p>}
    </>
  )
}
