import {
  type Automation,
  type AutomationRun,
  automationTriggerMode,
  formatEventTriggers,
} from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import { describeCronWith } from "@sma1lboy/rove-core/automations/cron-core.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Switch } from "@sma1lboy/rove-ui/switch.tsx"
import { useState } from "react"
import { t, useLocale } from "../i18n/index.ts"
import { capitalOr, fill, useCopy, useCronTranslate } from "../mods/pages-kit.ts"
import { openMenu } from "../ui.ts"
import { KICKER } from "../ui/controls/text.ts"
import { RT_FAILURE, RT_HEAD, RT_META, RT_NAME, RT_PROMPT_CLAMP, rtPromptClass } from "../ui/pages/routines.ts"
import { PG_ACTIONS } from "../ui/shell/page.ts"
import { RunLog } from "./routine-run-log.tsx"
import { failureText } from "./routine-run-text.ts"
import { RoutineRuns } from "./routine-runs.tsx"
import { type SchedulePreview, nextRunText } from "./routine-schedule.tsx"
import { WebhookAddress } from "./routine-webhook.tsx"
import type { RoutineFailure } from "./routines-data.ts"

export function RoutineDetail(props: {
  routine: Automation
  failure?: RoutineFailure
  runs: readonly AutomationRun[]
  historyNotice?: string
  runsPending?: boolean
  runsStale?: boolean
  busy: boolean
  project: string
  engine: string | null
  engineList: React.ReactNode
  targetTitle: string | undefined
  now: number
  when: (iso: string | undefined) => string
  openRun: (taskId: string, tabId?: string) => void
  onRunNow: () => void
  onToggle: (next: boolean) => Promise<unknown>
  onToggleShown?: (next: boolean) => void
  onEdit: ((startAt?: "name" | "schedule") => void) | undefined
  zone: SchedulePreview | undefined
  onDelete: () => void
  onOpenDelivery: (() => void) | undefined
  onChangeEngine: () => void
}) {
  const { auto } = useCopy()
  const cronT = useCronTranslate()
  useLocale()
  const { routine, busy, when, failure } = props
  const failedTask = failure?.taskId
  const mode = automationTriggerMode(routine)
  const described = routine.schedule ? capitalOr(describeCronWith(routine.schedule, cronT)) : null
  const eventsText = formatEventTriggers(routine)
  const [openFor, setOpenFor] = useState<string | null>(null)
  const promptOpen = openFor === routine.id
  const promptLong = (routine.prompt ?? "").split("\n").length > 4 || (routine.prompt ?? "").length > 320
  const triggerLabel =
    mode === "hybrid" ? auto.triggerHybrid : mode === "event" ? auto.triggerEvent : auto.triggerSchedule
  return (
    <>
      <div className={RT_HEAD}>
        <h2 className={RT_NAME}>{routine.name}</h2>
        <span className={PG_ACTIONS}>
          <span
            className={`text-meta ${routine.enabled ? "text-muted-foreground" : "text-warning"}`}
            data-routine-state={routine.enabled ? "active" : "paused"}
          >
            {t(routine.enabled ? "pages.routinesActive" : "pages.routinesPaused")}
          </span>
          <Switch
            key={routine.id}
            on={routine.enabled}
            title={t(routine.enabled ? "pages.routinePause" : "pages.routineEnable")}
            aria-label={t(routine.enabled ? "pages.routinePause" : "pages.routineEnable")}
            onFlip={props.onToggle}
            onShown={props.onToggleShown}
          />
          <Button onClick={props.onRunNow}>{t("pages.routineRunNow")}</Button>
          {props.onEdit && (
            <Button
              variant="icon"
              disabled={busy}
              title={t("pages.routineEdit")}
              aria-label={t("pages.routineEdit")}
              onClick={() => props.onEdit?.()}
            >
              <Icon name="edit" />
            </Button>
          )}
          <Button
            variant="icon"
            disabled={busy}
            title={t("pages.phone.more")}
            aria-label={t("pages.phone.more")}
            aria-haspopup="menu"
            data-routine-more
            onClick={(e) => openMenu(e, [{ label: t("pages.routineDelete"), danger: true, run: props.onDelete }])}
          >
            <Icon name="more" />
          </Button>
        </span>
      </div>
      {failure && (
        <p className={RT_FAILURE} data-routine-failure>
          <span className="flex-none text-warning">{t("pages.routineFailedAt", { when: when(failure.at) })}</span>
          <span className="min-w-0 wrap-anywhere">{failureText(failure)}</span>
          {failedTask && (
            <Button variant="link" onClick={() => props.openRun(failedTask, failure.tabId)}>
              {t("pages.routineOpenRun")}
            </Button>
          )}
        </p>
      )}
      <dl className={RT_META}>
        <dt className="text-muted-foreground">{t("pages.routineTrigger")}</dt>
        <dd>{triggerLabel}</dd>
        {routine.schedule && (
          <>
            <dt className="text-muted-foreground">{t("pages.routineSchedule")}</dt>
            <dd>
              {props.onEdit ? (
                <Button variant="link" disabled={busy} onClick={() => props.onEdit?.("schedule")}>
                  {described ?? <span className="mono">{routine.schedule}</span>}
                </Button>
              ) : (
                (described ?? <span className="mono">{routine.schedule}</span>)
              )}
              {described && <span className="mono text-muted-foreground">{`  ${routine.schedule}`}</span>}
            </dd>
            <dt className="text-muted-foreground">{t("pages.routineNext")}</dt>
            <dd className={routine.enabled ? "" : "text-warning"}>
              {routine.enabled ? nextRunText(routine.nextRunAt, props.zone, when) : auto.paused}
            </dd>
          </>
        )}
        {eventsText && (
          <>
            <dt className="text-muted-foreground">{t("pages.routineEvents")}</dt>
            <dd className="mono">{eventsText}</dd>
          </>
        )}
        {routine.webhook && (
          <>
            <dt className="text-muted-foreground">{t("pages.routineWebhook")}</dt>
            <dd>
              <WebhookAddress id={routine.id} />
            </dd>
          </>
        )}
        <dt className="text-muted-foreground">{t("pages.routineProject")}</dt>
        <dd>{props.project}</dd>
        {!routine.script && (
          <>
            <dt className="text-muted-foreground">{t("pages.routineDelivers")}</dt>
            <dd>
              <Delivers routine={routine} targetTitle={props.targetTitle} onOpen={props.onOpenDelivery} />
            </dd>
          </>
        )}
        {props.engine && (
          <>
            <dt className="text-muted-foreground">{t("pages.routineEngine")}</dt>
            <dd className="min-w-0">{props.engineList}</dd>
          </>
        )}
      </dl>
      {routine.precheck && (
        <p className="mono text-muted-foreground">{fill(auto.precheck, { command: routine.precheck.command })}</p>
      )}
      {routine.script ? (
        <>
          <h2 className={`${KICKER} text-muted-foreground`}>{t("pages.routineScript")}</h2>
          <p className={`mono ${rtPromptClass(true)}`}>{routine.script.command}</p>
        </>
      ) : (
        <>
          <h2 className={`${KICKER} text-muted-foreground`}>{t("pages.routinePrompt")}</h2>
          <p className={rtPromptClass(promptOpen || !promptLong)}>
            <span className={promptOpen || !promptLong ? undefined : RT_PROMPT_CLAMP}>{routine.prompt}</span>
          </p>
          {promptLong && (
            <Button variant="link" className="self-start" onClick={() => setOpenFor(promptOpen ? null : routine.id)}>
              {t(promptOpen ? "pages.routineShowLess" : "pages.routineShowAll")}
            </Button>
          )}
        </>
      )}

      <RunLog
        runs={props.runs}
        notice={props.historyNotice}
        pending={props.runsPending}
        stale={props.runsStale}
        of={routine.id}
        now={props.now}
        when={when}
        openRun={props.openRun}
      />
      <RoutineRuns
        runs={props.runs}
        notice={props.historyNotice}
        pending={props.runsPending}
        stale={props.runsStale}
        of={routine.id}
        when={when}
      />
    </>
  )
}

export function Delivers(props: {
  routine: Automation
  targetTitle: string | undefined
  onOpen: (() => void) | undefined
}) {
  const { auto } = useCopy()
  const { routine } = props
  const text = routine.target
    ? fill(auto.targetExisting, { task: props.targetTitle ?? routine.target.taskId, tab: routine.target.tabId })
    : routine.persistentSession
      ? routine.newConversation
        ? auto.targetStandingNew
        : auto.targetStanding
      : auto.targetFresh
  return props.onOpen ? (
    <Button variant="link" className="text-left" onClick={props.onOpen}>
      {text}
    </Button>
  ) : (
    text
  )
}
