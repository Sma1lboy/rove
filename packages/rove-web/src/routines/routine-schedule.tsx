import {
  DOW_CODES,
  type SchedulePick,
  cronProblem,
  describeCronWith,
  readSchedule,
  writeSchedule,
} from "@sma1lboy/rove-core/automations/cron-core.ts"
import { INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { useRef, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { useRemembered } from "../lib/remembered.ts"
import { sundayBasedWeekday, weekdayDayClock } from "../lib/when.ts"
import { capitalOr, useCopy, useCronTranslate } from "../mods/pages-kit.ts"
import { ChipRow } from "../ui/controls/chip-row.tsx"
import { FIELD, FIELD_LABEL, chipClass } from "../ui/controls/form.ts"
import { Select } from "../ui/controls/select.tsx"
import { RT_DAY, RT_DAYS, RT_TIME, RT_WHEN } from "../ui/pages/routines.ts"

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

export function useSchedulePreview(client: BridgeClient, schedule: string | undefined): SchedulePreview | undefined {
  const valid = schedule !== undefined && cronProblem(schedule) === null
  return useRemembered<SchedulePreview>(client, "routine.preview", valid ? { schedule: spaced(schedule) } : null).value
}

export const spaced = (schedule: string): string => schedule.trim().split(/\s+/).join(" ")

export function nextRunText(iso: string, zone: SchedulePreview | undefined): string {
  const away = zone && zone.timeZone !== Intl.DateTimeFormat().resolvedOptions().timeZone
  return `${weekdayDayClock(iso, zone?.timeZone)}${away ? ` · ${t("routineForm.otherClock", { computer: zone.computer })}` : ""}`
}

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
  fieldRef: (el: HTMLElement | null) => void
}) {
  const { auto } = useCopy()
  const cronT = useCronTranslate()
  const { value, onChange } = props
  const pick = readSchedule(value)
  const [custom, setCustom] = useState(pick === null)
  const kind: Kind = custom || !pick ? "custom" : pick.kind
  const left = useRef(new Map<Kind, string>())
  const time = useRef(timeOf(pick))
  if (pick && "time" in pick) time.current = pick.time
  const preview = useSchedulePreview(props.client, value)

  const choose = (next: Kind) => {
    left.current.set(kind, value)
    setCustom(next === "custom")
    const before = left.current.get(next)
    const was = before === undefined ? null : readSchedule(before)
    if (before !== undefined && (!was || !("time" in was) || was.time === time.current)) return onChange(before)
    const at = time.current
    if (next === "interval") onChange(writeSchedule({ kind: next, unit: "hour", every: 2 }))
    else if (next === "weekly") onChange(writeSchedule({ kind: next, days: [1], time: at }))
    else if (next === "monthly") onChange(writeSchedule({ kind: next, day: 1, time: at }))
    else if (next !== "custom") onChange(writeSchedule({ kind: next, time: at }))
  }
  const intervalLabel = (id: string) => {
    const [every, unit] = id.split(" ")
    return Number(every) === 1 ? t("routineForm.everyHour") : t(`routineForm.every_${unit}`, { n: Number(every) })
  }
  const problem = problemText(value, auto.cronField)
  const said = custom && !problem ? capitalOr(describeCronWith(value, cronT)) : null
  const interval = pick?.kind === "interval" ? `${pick.every} ${pick.unit}` : null
  return (
    <div className={FIELD}>
      <span className={FIELD_LABEL}>{t("routineForm.when")}</span>
      <ChipRow
        label={t("routineForm.when")}
        chosenRef={custom ? undefined : props.fieldRef}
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
          {pick.kind === "weekly" && (
            // biome-ignore lint/a11y/useSemanticElements: a fieldset cannot be a grid in every browser
            <div role="group" className={RT_DAYS} aria-label={t("routineForm.days")}>
              {WEEK.map((day) => {
                const on = pick.days.includes(day)
                const days = on ? pick.days.filter((d) => d !== day) : [...pick.days, day]
                return (
                  <button
                    type="button"
                    key={day}
                    aria-pressed={on}
                    className={`${chipClass(on)} ${RT_DAY}`}
                    onClick={() => days.length > 0 && onChange(writeSchedule({ ...pick, days }))}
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
      ) : preview?.runs.length === 0 ? (
        <ErrorLine>{auto.cronNever}</ErrorLine>
      ) : (
        <p className="m-0 min-h-[2lh] text-meta text-muted-foreground" data-next-runs="">
          {said && <span className="text-foreground">{`${said}. `}</span>}
          {preview &&
            t("routineForm.next", {
              runs: preview.runs.map((at) => weekdayDayClock(at, preview.timeZone)).join(" · "),
            })}
          {preview && <br />}
          {preview && t("routineForm.zone", { computer: preview.computer, zone: preview.timeZone })}
        </p>
      )}
    </div>
  )
}
