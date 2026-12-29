import {
  type AutomationRun,
  automationTriggerMode,
  formatEventTriggers,
  routineRunResponseState,
} from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import { describeCronWith } from "@sma1lboy/rove-core/automations/cron-core.ts"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { PhoneActions, PhoneFact, PhoneGroup, PhoneStatusRow } from "@sma1lboy/rove-ui/phone.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { SHEET_LIST, SHEET_SEP, Sheet, SheetRow } from "@sma1lboy/rove-ui/sheet.tsx"
import { Stale, staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { type ComponentProps, useState } from "react"
import { t, useLocale } from "../i18n/index.ts"
import { capital, capitalOr, useCopy, useCronTranslate } from "../mods/pages-kit.ts"
import { Pending } from "../ui/controls/stale.tsx"
import { LookDots } from "../ui/status/status-dots.tsx"
import { Delivers, type RoutineDetail } from "./routine-detail.tsx"
import { OUTCOMES, type Outcome, SOURCES, filterRuns, formatDuration, runDurationMs } from "./routine-run-log.ts"
import { runEngineLabel, useRunStatusText } from "./routine-run-log.tsx"
import { failureText, runErrorText } from "./routine-run-text.ts"
import { nextRunText } from "./routine-schedule.tsx"
import { WebhookAddress } from "./routine-webhook.tsx"
import { routineLook } from "./routines-data.ts"
import { RunResponse } from "./run-response.tsx"

const SHOWN = 20
const CARD_TEXT = "m-0 px-4 py-2 text-body whitespace-pre-wrap wrap-anywhere text-ink"

export function RoutineSheet(props: ComponentProps<typeof RoutineDetail> & { onClose: () => void }) {
  const { auto } = useCopy()
  const cronT = useCronTranslate()
  useLocale()
  const statusText = useRunStatusText()
  const { routine, runs, busy, when, failure } = props
  const failedTask = failure?.taskId
  const [filter, setFilter] = useState<{ readonly of: string; readonly outcome: Outcome | "all" }>({
    of: routine.id,
    outcome: "all",
  })
  const outcome = filter.of === routine.id ? filter.outcome : "all"
  const [more, setMore] = useState(false)
  const mode = automationTriggerMode(routine)
  const eventsText = formatEventTriggers(routine)
  const triggerLabel =
    mode === "hybrid" ? auto.triggerHybrid : mode === "event" ? auto.triggerEvent : auto.triggerSchedule
  const shown = filterRuns(runs, outcome === "all" ? null : outcome)
  const last = filterRuns(runs, null)[0]
  const lastTask = last?.taskId
  const edit =
    props.onEdit &&
    ((startAt?: "schedule") => {
      props.onClose()
      props.onEdit?.(startAt)
    })
  const responded = runs.filter((run) => run.response)
  return (
    <Sheet label={routine.name} title={routine.name} onClose={props.onClose}>
      {() => (
        <>
          <div className={`${SHEET_LIST} gap-4 pt-1 pb-3`} data-routine-sheet>
            {failure && (
              <PhoneGroup inset>
                <p className={`${CARD_TEXT} font-sans`} data-routine-failure>
                  <span className="text-warning">{t("pages.routineFailedAt", { when: when(failure.at) })}</span>
                  {` · ${failureText(failure)}`}
                </p>
                {failedTask && (
                  <PhoneFact label={t("pages.routineOpenRun")} onClick={() => props.openRun(failedTask, failure.tabId)}>
                    {""}
                  </PhoneFact>
                )}
              </PhoneGroup>
            )}
            <PhoneGroup inset>
              <PhoneFact label={t("pages.routineTrigger")}>{triggerLabel}</PhoneFact>
              {routine.schedule && (
                <>
                  <PhoneFact label={t("pages.routineSchedule")} onClick={edit && (() => edit("schedule"))}>
                    {capitalOr(describeCronWith(routine.schedule, cronT)) ?? (
                      <span className="font-mono">{routine.schedule}</span>
                    )}
                  </PhoneFact>
                  <PhoneFact label={t("pages.routineNext")}>
                    {routine.enabled ? nextRunText(routine.nextRunAt, props.zone, when) : auto.paused}
                  </PhoneFact>
                </>
              )}
              {eventsText && (
                <PhoneFact label={t("pages.routineEvents")}>
                  <span className="font-mono">{eventsText}</span>
                </PhoneFact>
              )}
              {routine.webhook && (
                <div className="flex flex-col gap-1 px-4 py-2 font-sans text-body">
                  <span className="text-muted-foreground">{t("pages.routineWebhook")}</span>
                  <WebhookAddress id={routine.id} />
                </div>
              )}

              <PhoneFact label={t("pages.routineProject")}>{props.project}</PhoneFact>
              {!routine.script && (
                <PhoneFact label={t("pages.routineDelivers")}>
                  <Delivers routine={routine} targetTitle={props.targetTitle} onOpen={props.onOpenDelivery} />
                </PhoneFact>
              )}
              <PhoneFact
                label={t("pages.phone.lastRun")}
                onClick={lastTask ? () => props.openRun(lastTask, last?.tabId) : undefined}
              >
                {last
                  ? `${capital(statusText(last))} · ${when(last.at)}`
                  : props.historyNotice || props.runsPending
                    ? "—"
                    : auto.noRuns.replace(/[.。]$/, "")}
              </PhoneFact>
            </PhoneGroup>

            {props.engine && (
              <PhoneGroup inset label={t("pages.routineEngine")}>
                <div className="px-4 py-2">{props.engineList}</div>
              </PhoneGroup>
            )}
            <PhoneGroup inset label={t(routine.script ? "pages.phone.script" : "pages.phone.prompt")}>
              <p className={`${CARD_TEXT} ${routine.script ? "font-mono" : "font-sans"}`}>
                {routine.script ? routine.script.command : routine.prompt}
              </p>
              {routine.precheck && (
                <PhoneFact label={t("pages.phone.precheck")}>
                  <span className="font-mono">{routine.precheck.command}</span>
                </PhoneFact>
              )}
            </PhoneGroup>

            <div className="flex flex-col gap-2">
              <p className="m-0 px-4 font-sans text-meta text-subtle">{t("runLog.title")}</p>
              <Segmented
                label={t("runLog.title")}
                value={outcome}
                picks={[
                  { value: "all" as const, label: t("runLog.all") },
                  ...OUTCOMES.map((o) => ({ value: o, label: t(`runLog.outcome.${o}`) })),
                ]}
                onPick={(next) => setFilter({ of: routine.id, outcome: next })}
              />
              {props.runsPending ? (
                <Pending rows={3} className="px-4" />
              ) : shown.length === 0 ? (
                <p className="m-0 px-4 font-sans text-body text-muted-foreground">
                  {props.historyNotice ?? (runs.length === 0 ? auto.noRuns : t("runLog.empty"))}
                </p>
              ) : (
                <Stale stale={props.runsStale === true}>
                  <PhoneGroup inset>
                    {shown.slice(0, SHOWN).map((run) => (
                      <RunRow
                        key={run.id}
                        run={run}
                        status={statusText(run)}
                        now={props.now}
                        when={when}
                        open={props.openRun}
                      />
                    ))}
                  </PhoneGroup>
                </Stale>
              )}
              {shown.length > SHOWN && (
                <p className="m-0 px-4 font-sans text-meta text-muted-foreground">
                  {t("runLog.more", { count: shown.length - SHOWN })}
                </p>
              )}
            </div>

            <PhoneGroup inset label={t("pages.phone.responses")}>
              {props.runsPending ? (
                <Pending rows={2} className="px-4 py-1" />
              ) : responded.length === 0 ? (
                <p className={`${CARD_TEXT} font-sans text-muted-foreground`}>
                  {props.historyNotice ?? t("pages.phone.noResponses")}
                </p>
              ) : (
                responded.map((run) => (
                  <div key={run.id} className={`flex flex-col gap-1 px-4 py-2 ${staleClass(props.runsStale === true)}`}>
                    <span className="font-sans text-meta text-muted-foreground">{`#${run.runNumber} · ${when(run.response?.at)}`}</span>
                    <RunResponse run={run} className="m-0 font-sans text-body wrap-anywhere text-ink" />
                  </div>
                ))
              )}
            </PhoneGroup>
          </div>
          <div className="flex flex-none px-4 pt-2">
            <PhoneActions
              actions={[
                { label: t("pages.phone.more"), glyph: <Mark is="more" />, onClick: () => setMore(true) },
                {
                  label: t(routine.enabled ? "pages.phone.pause" : "pages.phone.enable"),
                  disabled: busy,
                  onClick: () => void props.onToggle(!routine.enabled).catch(() => {}),
                },
                { label: t("pages.phone.runNow"), tone: "accent", disabled: busy, onClick: props.onRunNow },
              ]}
            />
          </div>
          {more && (
            <Sheet label={t("pages.phone.more")} onClose={() => setMore(false)}>
              {(close) => (
                <div className={SHEET_LIST}>
                  {edit && <SheetRow onClick={() => edit()}>{t("pages.editRoutine")}</SheetRow>}
                  {props.engine && (
                    <SheetRow
                      onClick={() => {
                        props.onClose()
                        props.onChangeEngine()
                      }}
                    >
                      {t("pages.phone.changeEngine")}
                    </SheetRow>
                  )}
                  {props.engine && <hr className={SHEET_SEP} />}
                  <SheetRow
                    tone="danger"
                    data-routine-delete
                    onClick={() => {
                      props.onClose()
                      props.onDelete()
                    }}
                  >
                    {t("pages.phone.deleteRoutine")}
                  </SheetRow>
                  <SheetRow tone="cancel" onClick={close}>
                    {t("menu.cancel")}
                  </SheetRow>
                </div>
              )}
            </Sheet>
          )}
        </>
      )}
    </Sheet>
  )
}

function RunRow(props: {
  run: AutomationRun
  status: string
  now: number
  when: (iso: string | undefined) => string
  open: (taskId: string, tabId?: string) => void
}) {
  const { auto } = useCopy()
  const { run } = props
  const state = routineRunResponseState(run, props.now)
  const why = run.deliveryMissing
  const duration = runDurationMs(run)
  const taskId = run.taskId
  const line = [
    props.when(run.at),
    t(`runLog.source.${SOURCES[run.trigger]}`),
    duration !== null ? formatDuration(duration) : null,
    why
      ? failureText(why)
      : state === "awaiting"
        ? auto.responseAwaiting
        : state === "missing"
          ? auto.responseMissing
          : null,
    run.error ? runErrorText(run.error).summary : null,
  ]
  return (
    <PhoneStatusRow
      mark={null}
      data-run-link=""
      title={[`#${run.runNumber} ${props.status}`, run.tabId].filter(Boolean).join(" · ")}
      line2={
        <span className="min-w-0 wrap-anywhere">{[runEngineLabel(run), ...line].filter(Boolean).join(" · ")}</span>
      }
      status={<LookDots look={routineLook(run.status, true, run.deliveryStatus === "missing")} />}
      disabled={!taskId}
      onClick={() => taskId && props.open(taskId, run.tabId)}
    />
  )
}
