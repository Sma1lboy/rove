import { type AutomationRun, routineRunResponseState } from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { Stale } from "@sma1lboy/rove-ui/stale.tsx"
import { useState } from "react"
import { t, useLocale } from "../i18n/index.ts"
import { fill, useCopy } from "../mods/pages-kit.ts"
import { Pending } from "../ui/controls/stale.tsx"
import { KICKER } from "../ui/controls/text.ts"
import {
  RT_GROW,
  RT_RUN,
  RT_RUN_COUNT,
  RT_RUN_ERROR,
  RT_RUN_LINE,
  RT_RUN_OPEN,
  RT_RUN_UNDER,
} from "../ui/pages/routines.ts"
import { LookDots } from "../ui/status/status-dots.tsx"
import {
  OUTCOMES,
  type Outcome,
  SOURCES,
  filterRuns,
  formatDuration,
  groupRuns,
  runDurationMs,
} from "./routine-run-log.ts"
import { failureText, runErrorText } from "./routine-run-text.ts"
import { routineLook } from "./routines-data.ts"

const SHOWN = 30

export function useRunStatusText(): (run: AutomationRun) => string {
  useLocale()
  const { auto } = useCopy()
  return (run) => {
    if (run.deliveryMissing) return t("runLog.outcome.failed").toLocaleLowerCase()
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
  pending?: boolean
  stale?: boolean
  of?: string
}) {
  useLocale()
  const { auto } = useCopy()
  const [filter, setFilter] = useState<{ readonly of: string | undefined; readonly outcome: Outcome | null }>({
    of: props.of,
    outcome: null,
  })
  const outcome = filter.of === props.of ? filter.outcome : null
  const shown = filterRuns(props.runs, outcome)
  const statusText = useRunStatusText()
  return (
    <>
      <h2 className={`${KICKER} text-muted-foreground`}>{t("runLog.title")}</h2>
      <div>
        <Segmented
          label={t("runLog.title")}
          value={outcome ?? "all"}
          picks={[
            { value: "all" as const, label: t("runLog.all") },
            ...OUTCOMES.map((o) => ({ value: o, label: t(`runLog.outcome.${o}`) })),
          ]}
          onPick={(next) => setFilter({ of: props.of, outcome: next === "all" ? null : next })}
        />
      </div>
      {props.pending ? (
        <Pending rows={3} row="h-5" />
      ) : (
        <Stale key={props.of} stale={props.stale === true} className="flex flex-col gap-2">
          {shown.length === 0 ? (
            <p className="text-muted-foreground">
              {props.notice ?? (props.runs.length === 0 ? auto.noRuns : t("runLog.empty"))}
            </p>
          ) : (
            groupRuns(shown.slice(0, SHOWN)).map(({ runs }) => {
              const run = runs[0] as AutomationRun
              const oldest = runs.at(-1) as AutomationRun
              const state = routineRunResponseState(run, props.now)
              const why = run.deliveryMissing
              const note = why
                ? ""
                : state === "awaiting"
                  ? `, ${auto.responseAwaiting}`
                  : state === "missing"
                    ? `, ${auto.responseMissing}`
                    : ""
              const duration = runDurationMs(run)
              const numbers = runs.length > 1 ? `#${run.runNumber}–${oldest.runNumber}` : `#${run.runNumber}`
              const line = (
                <>
                  <LookDots look={routineLook(run.status, true, run.deliveryStatus === "missing")} />
                  <span className={RT_GROW} title={run.event}>
                    {`${statusText(run)}${run.tabId ? `, ${run.tabId}` : ""}${run.event ? ` · ${run.event}` : ""}${note}`}
                    {runs.length > 1 && <span className={RT_RUN_COUNT}>{`×${runs.length}`}</span>}
                  </span>
                  <span className="font-mono text-subtle">{numbers}</span>
                  <span className="text-subtle">{t(`runLog.source.${SOURCES[run.trigger]}`)}</span>
                  {duration !== null && <span className="text-muted-foreground">{formatDuration(duration)}</span>}
                  <span className="text-muted-foreground">{props.when(run.at)}</span>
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
                  {run.engine && <div className={RT_RUN_UNDER}>{runEngineLabel(run)}</div>}
                  {why && (
                    <div className={RT_RUN_UNDER} data-run-why>
                      {failureText(why)}
                    </div>
                  )}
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
          {shown.length > SHOWN && (
            <p className="text-muted-foreground">{t("runLog.more", { count: shown.length - SHOWN })}</p>
          )}
        </Stale>
      )}
    </>
  )
}
