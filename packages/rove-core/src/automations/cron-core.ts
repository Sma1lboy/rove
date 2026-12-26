import {
  type CronProblem,
  type ParsedCron,
  cronProblem,
  isValidCron,
  nextCronAfter,
  nextCronRuns,
  parseCron,
} from "@sma1lboy/rove-daemon/daemon/automations/cron.ts"
import { relativeBuckets } from "../lib/pure/display/relative-time"

export { type CronProblem, cronProblem, isValidCron, nextCronRuns }

export type Translate = (key: string, params?: Record<string, string | number>) => string

export const CRON_SEGMENTS = ["minute", "hour", "dayOfMonth", "month", "dayOfWeek"] as const
export type CronSegment = (typeof CRON_SEGMENTS)[number]

export function splitCron(expression: string): string[] {
  const parts = expression.trim().split(/\s+/).filter(Boolean)
  return CRON_SEGMENTS.map((_, index) => parts[index] ?? "*")
}

export function joinCron(parts: readonly string[]): string {
  return CRON_SEGMENTS.map((_, index) => parts[index] ?? "*").join(" ")
}

const MINUTE_LADDER = ["*", "*/5", "*/10", "*/15", "*/30", ...range(0, 59)]
const HOUR_LADDER = ["*", "*/2", "*/3", "*/4", "*/6", "*/12", ...range(0, 23)]
const DOM_LADDER = ["*", ...range(1, 31)]
const MONTH_LADDER = ["*", "JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"]
const DOW_LADDER = ["*", "MON-FRI", "SAT,SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"]

export const DOW_CODES = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"] as const

function range(from: number, to: number): string[] {
  const out: string[] = []
  for (let n = from; n <= to; n++) out.push(String(n))
  return out
}

const LADDERS: Record<CronSegment, readonly string[]> = {
  minute: MINUTE_LADDER,
  hour: HOUR_LADDER,
  dayOfMonth: DOM_LADDER,
  month: MONTH_LADDER,
  dayOfWeek: DOW_LADDER,
}

export function ladderFor(segment: CronSegment): readonly string[] {
  return LADDERS[segment]
}

export function stepSegment(segment: CronSegment, current: string, delta: 1 | -1): string {
  const ladder = LADDERS[segment]
  const index = ladder.indexOf(current.trim().toUpperCase())
  if (index < 0) return (delta > 0 ? ladder[0] : ladder[ladder.length - 1]) ?? current
  const next = (index + delta + ladder.length) % ladder.length
  return ladder[next] ?? current
}

export function moveSegmentCursor(cursor: number, delta: 1 | -1): number {
  return Math.min(Math.max(cursor + delta, 0), CRON_SEGMENTS.length - 1)
}

export function setSegment(expression: string, index: number, value: string): string {
  const parts = splitCron(expression)
  if (index < 0 || index >= CRON_SEGMENTS.length) return joinCron(parts)
  parts[index] = value
  return joinCron(parts)
}

export type SchedulePick =
  | { readonly kind: "interval"; readonly unit: "minute" | "hour"; readonly every: number }
  | { readonly kind: "daily" | "weekdays"; readonly time: string }
  | { readonly kind: "weekly"; readonly days: readonly number[]; readonly time: string }
  | { readonly kind: "monthly"; readonly day: number; readonly time: string }

const WEEKDAYS = [1, 2, 3, 4, 5]
const dowCode = (day: number): string => DOW_CODES[(day + 6) % 7] ?? "MON"
const mondayFirst = (days: Iterable<number>): number[] => [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
const isEvery = (values: ReadonlySet<number>, every: number, size: number): boolean =>
  size % every === 0 && values.size === size / every && [...values].every((v) => v % every === 0)

function parsed(expression: string): ParsedCron | null {
  return isValidCron(expression) ? parseCron(expression) : null
}

export function readSchedule(expression: string): SchedulePick | null {
  const rule = parsed(expression)
  if (!rule || rule.months.size !== 12) return null
  const { minutes, hours, daysOfMonth, daysOfWeek } = rule
  const everyDay = daysOfMonth.size === 31 && daysOfWeek.size === 7
  const [minute = 0] = minutes
  const [hour = 0] = hours
  if (everyDay && hours.size === 24 && minutes.size > 1) {
    const every = 60 / minutes.size
    return every > 1 && isEvery(minutes, every, 60) ? { kind: "interval", unit: "minute", every } : null
  }
  if (minutes.size !== 1) return null
  if (hours.size > 1) {
    const every = 24 / hours.size
    return everyDay && minute === 0 && isEvery(hours, every, 24) ? { kind: "interval", unit: "hour", every } : null
  }
  const time = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`
  if (everyDay) return { kind: "daily", time }
  if (daysOfWeek.size === 7 && daysOfMonth.size === 1 && !rule.dayOfWeekRestricted)
    return { kind: "monthly", day: [...daysOfMonth][0] ?? 1, time }
  if (daysOfMonth.size !== 31 || rule.dayOfMonthRestricted) return null
  const days = mondayFirst(daysOfWeek)
  return days.join() === WEEKDAYS.join() ? { kind: "weekdays", time } : { kind: "weekly", days, time }
}

export function writeSchedule(pick: SchedulePick): string {
  if (pick.kind === "interval") {
    const step = pick.every === 1 ? "*" : `*/${pick.every}`
    return pick.unit === "minute" ? `${step} * * * *` : `0 ${step} * * *`
  }
  const [hour, minute] = pick.time.split(":").map(Number)
  const at = `${minute} ${hour}`
  if (pick.kind === "monthly") return `${at} ${pick.day} * *`
  const days =
    pick.kind === "weekly" ? mondayFirst(pick.days).map(dowCode).join(",") : pick.kind === "daily" ? "*" : "MON-FRI"
  return `${at} * * ${days}`
}

export function describeCronWith(expression: string, t: Translate): string | null {
  const pick = readSchedule(expression)
  if (pick?.kind === "monthly") {
    const at = t("automations.schedule.atClock", { time: pick.time })
    return t("automations.schedule.monthly", { day: pick.day, at })
  }
  const rule = parsed(expression)
  if (!rule || rule.months.size !== 12 || rule.daysOfMonth.size !== 31 || rule.dayOfMonthRestricted) return null
  const [minute = "", hour = ""] = splitCron(expression)
  const timeOfDay = describeTimeOfDay(minute, hour, t)
  if (!timeOfDay) return null
  const { at, bare } = timeOfDay
  const days = mondayFirst(rule.daysOfWeek)
  if (days.length === 7) return bare ? at : t("automations.schedule.everyDay", { at })
  if (days.join() === WEEKDAYS.join()) return t("automations.schedule.weekdays", { at })
  if (days.join() === "6,0") return t("automations.schedule.weekends", { at })
  const weekday = days.map((day) => t(`automations.schedule.dow.${dowCode(day)}`)).join(t("automations.schedule.and"))
  return t("automations.schedule.onWeekday", { weekday, at })
}

function describeTimeOfDay(minute: string, hour: string, t: Translate): { at: string; bare: boolean } | null {
  if (hour === "*") {
    if (minute === "*") return { at: t("automations.schedule.everyMinute"), bare: true }
    if (minute.startsWith("*/"))
      return { at: t("automations.schedule.everyMinutes", { n: minute.slice(2) }), bare: true }
    if (/^\d+$/.test(minute))
      return { at: t("automations.schedule.hourlyAt", { minute: minute.padStart(2, "0") }), bare: true }
    return null
  }
  if (hour.startsWith("*/") && Number(minute) === 0)
    return { at: t("automations.schedule.everyHours", { n: hour.slice(2) }), bare: true }
  if (/^\d+$/.test(hour) && /^\d+$/.test(minute)) {
    const time = `${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`
    return { at: t("automations.schedule.atClock", { time }), bare: false }
  }
  return null
}

export type SchedulePreview =
  | { readonly kind: "invalid" }
  | { readonly kind: "never" }
  | { readonly kind: "ok"; readonly nextRunMs: number; readonly relative: string; readonly absolute: string }

export function previewScheduleWith(expression: string, nowMs: number, t: Translate, locale: string): SchedulePreview {
  const trimmed = expression.trim()
  if (!isValidCron(trimmed)) return { kind: "invalid" }
  let nextRunMs: number
  try {
    nextRunMs = nextCronAfter(trimmed, nowMs)
  } catch {
    return { kind: "never" }
  }
  return {
    kind: "ok",
    nextRunMs,
    relative: formatRelative(nextRunMs - nowMs, t),
    absolute: formatAbsolute(nextRunMs, nowMs, t, locale),
  }
}

function formatRelative(deltaMs: number, t: Translate): string {
  const { minutes, hours, days } = relativeBuckets(deltaMs)
  if (minutes < 60) return t("automations.when.inMinutes", { n: Math.max(1, minutes) })
  if (hours < 24) return t("automations.when.inHours", { n: hours })
  return t("automations.when.inDays", { n: days })
}

function formatAbsolute(atMs: number, nowMs: number, t: Translate, locale: string): string {
  const at = new Date(atMs)
  const time = `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`
  const now = new Date(nowMs)
  const sameDay =
    at.getFullYear() === now.getFullYear() && at.getMonth() === now.getMonth() && at.getDate() === now.getDate()
  if (sameDay) return time
  const withinWeek = atMs - nowMs < 6 * 24 * 60 * 60 * 1000
  const withYear = atMs - nowMs >= 180 * 24 * 60 * 60 * 1000
  const date = at.toLocaleDateString(
    locale,
    withinWeek
      ? { weekday: "short" }
      : { weekday: "short", month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}) },
  )
  return withinWeek ? `${date} ${time}` : t("automations.when.dateTime", { date, time })
}
