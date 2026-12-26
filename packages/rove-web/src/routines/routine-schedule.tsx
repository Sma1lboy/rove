import {
  DOW_CODES,
  type SchedulePick,
  cronProblem,
  describeCronWith,
  nextCronRuns,
  readSchedule,
  writeSchedule,
} from "@sma1lboy/rove-core/automations/cron-core.ts"
import { INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { useRef, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { useRemembered } from "../lib/remembered.ts"
import { needsYear, sundayBasedWeekday, weekdayDayClock } from "../lib/when.ts"
import { capital, capitalOr, useCopy, useCronTranslate } from "../mods/pages-kit.ts"
import { ChipRow } from "../ui/controls/chip-row.tsx"
import { FIELD, FIELD_LABEL, chipClass } from "../ui/controls/form.ts"
import { Select } from "../ui/controls/select.tsx"
import { RT_DAY, RT_DAYS, RT_NEXT, RT_TIME, RT_WHEN } from "../ui/pages/routines.ts"

const KINDS = ["weekdays", "daily", "weekly", "monthly", "interval", "custom"] as const
type Kind = (typeof KINDS)[number]
const INTERVALS = ["5 minute", "10 minute", "15 minute", "30 minute", ...[1, 2, 3, 4, 6, 8, 12].map((n) => `${n} hour`)]
const WEEK = DOW_CODES.map((_, i) => (i + 1) % 7)
const MONTH = Array.from({ length: 31 }, (_, i) => i + 1)

export interface SchedulePreview {
  readonly runs: readonly string[]
  readonly timeZone: string
  readonly computer: string
}

export function useSchedulePreview(client: BridgeClient, schedule: string | undefined) {
  const valid = schedule !== undefined && cronProblem(schedule) === null
  return useRemembered<SchedulePreview>(client, "routine.preview", valid ? { schedule: spaced(schedule) } : null)
}

export const spaced = (schedule: string): string => schedule.trim().split(/\s+/).join(" ")

export function nextRunText(
  iso: string | undefined,
  zone: SchedulePreview | undefined,
  when: (iso: string | undefined) => string,
): string {
  const at = iso ? Date.parse(iso) : Number.NaN
  if (!Number.isFinite(at)) return "—"
  const away = zone && zone.timeZone !== Intl.DateTimeFormat().resolvedOptions().timeZone
  return [
    at - Date.now() < 86_400_000 ? capital(when(iso)) : null,
    weekdayDayClock(at, zone?.timeZone, needsYear(at)),
    away ? t("routineForm.otherClock", { computer: zone.computer }) : null,
  ]
    .filter(Boolean)
    .join(" · ")
}

const daysOf = (pick: SchedulePick | null): readonly number[] =>
  pick?.kind === "weekly"
    ? pick.days
    : pick?.kind === "daily"
      ? WEEK
      : pick?.kind === "weekdays"
        ? WEEK.slice(0, 5)
        : [1]

const timeOf = (pick: SchedulePick | null): string => (pick && "time" in pick ? pick.time : "09:00")

function problemText(schedule: string, fields: Record<string, string>): string | null {
  const problem = cronProblem(schedule)
  if (!problem) return null
  if (problem.kind === "too-long") return t("routineForm.cronLong")
  if (problem.kind === "fields") return t("routineForm.cronFields", { got: problem.got })
  const { part } = problem
  const field = {
    minute: fields.minute,
    hour: fields.hour,
    "day-of-month": fields.dayOfMonth,
    month: fields.month,
    weekday: fields.dayOfWeek,
  }[problem.field] as string
  return problem.kind === "invalid"
    ? t("routineForm.cronInvalid", { field, part })
    : t("routineForm.cronRange", { field, part, range: t(`routineForm.range.${problem.field}`) })
}

export function ScheduleField(props: {
  client: BridgeClient
  value: string
  onChange: (schedule: string) => void
  paused?: boolean
  fieldRef: (el: HTMLElement | null) => void
}) {
  const { auto } = useCopy()
  const cronT = useCronTranslate()
  const { value, onChange } = props
  const pick = readSchedule(value)
  const [kind, setKind] = useState<Kind>(pick?.kind ?? "custom")
  const left = useRef(new Map<Kind, string>())
  const time = useRef(timeOf(pick))
  if (pick && "time" in pick) time.current = pick.time
  const answer = useSchedulePreview(props.client, value)
  const problem = problemText(value, auto.cronField)
  const runs = answer.value?.runs ?? (answer.failed && !problem ? nextCronRuns(value, Date.now(), 3) : undefined)

  const choose = (next: Kind) => {
    left.current.set(kind, value)
    setKind(next)
    const before = left.current.get(next)
    const was = before === undefined ? null : readSchedule(before)
    if (next === "custom") {
      if (before !== undefined && !was) onChange(before)
      return
    }
    if (kind === "custom" && pick?.kind === next) return
    if (before !== undefined && was && (!("time" in was) || was.time === time.current)) return onChange(before)
    const at = time.current
    if (next === "interval") onChange(writeSchedule({ kind: next, unit: "hour", every: 2 }))
    else if (next === "weekly") onChange(writeSchedule({ kind: next, days: daysOf(was), time: at }))
    else if (next === "monthly")
      onChange(writeSchedule({ kind: next, day: was?.kind === "monthly" ? was.day : 1, time: at }))
    else onChange(writeSchedule({ kind: next, time: at }))
  }
  const intervalLabel = (id: string) => {
    const [every, unit] = id.split(" ")
    return Number(every) === 1 ? t("routineForm.everyHour") : t(`routineForm.every_${unit}`, { n: Number(every) })
  }
  const said = kind === "custom" && !problem ? capitalOr(describeCronWith(value, cronT)) : null
  const interval = pick?.kind === "interval" ? `${pick.every} ${pick.unit}` : null
  return (
    <div className={FIELD}>
      <span className={FIELD_LABEL}>{t("routineForm.when")}</span>
      <ChipRow
        label={t("routineForm.when")}
        chosenRef={kind === "custom" ? undefined : props.fieldRef}
        value={kind}
        onChange={choose}
        choices={KINDS.map((id) => ({ id, label: t(`routineForm.kind.${id}`) }))}
      />
      {kind === "custom" ? (
        <>
          <input
            ref={props.fieldRef}
            className={`${INPUT} mono`}
            aria-label={auto.fieldSchedule}
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
          <p className="m-0 text-meta text-muted-foreground">{t("routineForm.cronHint")}</p>
        </>
      ) : pick?.kind === "interval" ? (
        <Select
          label={t("routineForm.kind.interval")}
          value={interval ?? ""}
          picks={(INTERVALS.includes(interval ?? "") ? INTERVALS : [interval ?? "", ...INTERVALS]).map((id) => ({
            value: id,
            label: intervalLabel(id),
          }))}
          onPick={(id) => {
            const [every, unit] = id.split(" ")
            onChange(writeSchedule({ kind: "interval", unit: unit as "minute" | "hour", every: Number(every) }))
          }}
        />
      ) : pick ? (
        <>
          {kind === "weekly" && (
            // biome-ignore lint/a11y/useSemanticElements: a fieldset cannot be a grid in every browser
            <div role="group" className={RT_DAYS} aria-label={t("routineForm.days")}>
              {WEEK.map((day) => {
                const on = daysOf(pick).includes(day)
                const days = on ? daysOf(pick).filter((d) => d !== day) : [...daysOf(pick), day]
                return (
                  <button
                    type="button"
                    key={day}
                    aria-pressed={on}
                    className={`${chipClass(on)} ${RT_DAY}`}
                    onClick={() => days.length > 0 && onChange(writeSchedule({ kind, days, time: pick.time }))}
                  >
                    {sundayBasedWeekday(day)}
                  </button>
                )
              })}
            </div>
          )}
          <div className={RT_WHEN}>
            {pick.kind === "monthly" && (
              <Select
                label={t("routineForm.dayOfMonth")}
                value={pick.day}
                picks={MONTH.map((day) => ({ value: day, label: t("routineForm.onDay", { day }) }))}
                onPick={(day) => onChange(writeSchedule({ ...pick, day }))}
              />
            )}
            <input
              type="time"
              className={`${INPUT} ${RT_TIME}`}
              aria-label={t("routineForm.time")}
              value={pick.time}
              onChange={(e) => e.target.value && onChange(writeSchedule({ ...pick, time: e.target.value.slice(0, 5) }))}
            />
          </div>
        </>
      ) : null}
      {problem ? (
        <ErrorLine>{problem}</ErrorLine>
      ) : runs?.length === 0 ? (
        <ErrorLine>{auto.cronNever}</ErrorLine>
      ) : (
        <p className={RT_NEXT} data-next-runs="">
          {said && <span className="text-foreground">{`${said}. `}</span>}
          {runs &&
            t(props.paused ? "routineForm.nextPaused" : "routineForm.next", {
              runs: runs.map((at) => weekdayDayClock(at, answer.value?.timeZone, needsYear(at))).join(" · "),
            })}
          {runs && <br />}
          {answer.value
            ? t("routineForm.zone", { computer: answer.value.computer, zone: answer.value.timeZone })
            : runs && t("routineForm.zoneGuess")}
        </p>
      )}
    </div>
  )
}
