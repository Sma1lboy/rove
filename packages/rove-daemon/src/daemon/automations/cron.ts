const MINUTE_MS = 60_000

const SCAN_DAYS = 9 * 366

export interface ParsedCron {
  readonly minutes: ReadonlySet<number>
  readonly hours: ReadonlySet<number>
  readonly repeatsWithClock: boolean
  readonly daysOfMonth: ReadonlySet<number>
  readonly months: ReadonlySet<number>
  readonly daysOfWeek: ReadonlySet<number>
  readonly dayOfMonthRestricted: boolean
  readonly dayOfWeekRestricted: boolean
}

const MONTH_NAMES: ReadonlyMap<string, number> = new Map([
  ["JAN", 1],
  ["FEB", 2],
  ["MAR", 3],
  ["APR", 4],
  ["MAY", 5],
  ["JUN", 6],
  ["JUL", 7],
  ["AUG", 8],
  ["SEP", 9],
  ["OCT", 10],
  ["NOV", 11],
  ["DEC", 12],
])

const DAY_NAMES: ReadonlyMap<string, number> = new Map([
  ["SUN", 0],
  ["MON", 1],
  ["TUE", 2],
  ["WED", 3],
  ["THU", 4],
  ["FRI", 5],
  ["SAT", 6],
])

const MAX_EXPRESSION_LENGTH = 256

export type CronField = "minute" | "hour" | "day-of-month" | "month" | "weekday"

export type CronProblem =
  | { readonly kind: "too-long" }
  | { readonly kind: "fields"; readonly got: number }
  | { readonly kind: "invalid" | "range"; readonly field: CronField; readonly part: string }

class CronError extends Error {
  constructor(
    message: string,
    readonly problem: CronProblem,
  ) {
    super(message)
  }
}

const bad = (field: CronField, part: string, what = ""): CronError =>
  new CronError(`invalid cron ${field}${what}: ${part}`, { kind: "invalid", field, part })

function fieldNumber(raw: string, names: ReadonlyMap<string, number> | undefined, field: CronField): number {
  const token = raw.toUpperCase()
  const named = names?.get(token)
  if (named !== undefined) return named
  if (!/^\d+$/.test(token)) throw bad(field, raw)
  return Number(token)
}

function parseField(args: {
  value: string
  min: number
  max: number
  field: CronField
  names?: ReadonlyMap<string, number>
  normalize?: (value: number) => number
}): Set<number> {
  const out = new Set<number>()
  for (const part of args.value.split(",")) {
    if (part.length === 0) throw bad(args.field, args.value)
    const [spec, stepRaw, ...extra] = part.split("/")
    if (extra.length > 0 || spec === undefined) throw bad(args.field, part)
    let step = 1
    if (stepRaw !== undefined) {
      if (!/^\d+$/.test(stepRaw)) throw bad(args.field, part, " step")
      step = Number(stepRaw)
      if (step < 1) throw bad(args.field, part, " step")
    }

    let lo: number
    let hi: number
    if (spec === "*") {
      lo = args.min
      hi = args.max
    } else if (spec.includes("-")) {
      const [loRaw, hiRaw, ...rest] = spec.split("-")
      if (rest.length > 0 || loRaw === undefined || hiRaw === undefined) {
        throw bad(args.field, part, " range")
      }
      lo = fieldNumber(loRaw, args.names, args.field)
      hi = fieldNumber(hiRaw, args.names, args.field)
    } else {
      lo = fieldNumber(spec, args.names, args.field)
      hi = stepRaw === undefined ? lo : args.max
    }

    if (lo < args.min || hi > args.max || lo > hi) {
      throw new CronError(`cron ${args.field} out of range: ${part}`, { kind: "range", field: args.field, part })
    }
    for (let v = lo; v <= hi; v += step) out.add(args.normalize ? args.normalize(v) : v)
  }
  return out
}

export function parseCron(expression: string): ParsedCron {
  if (expression.length > MAX_EXPRESSION_LENGTH)
    throw new CronError("cron expression is too long", { kind: "too-long" })
  const fields = expression.trim().split(/\s+/).filter(Boolean)
  if (fields.length !== 5) {
    throw new CronError(`cron expression needs 5 fields (minute hour day month weekday), got ${fields.length}`, {
      kind: "fields",
      got: fields.length,
    })
  }
  const [minute, hour, dayOfMonth, month, dayOfWeek] = fields as [string, string, string, string, string]
  return {
    minutes: parseField({ value: minute, min: 0, max: 59, field: "minute" }),
    hours: parseField({ value: hour, min: 0, max: 23, field: "hour" }),
    repeatsWithClock: hour.startsWith("*"),
    daysOfMonth: parseField({ value: dayOfMonth, min: 1, max: 31, field: "day-of-month" }),
    months: parseField({ value: month, min: 1, max: 12, field: "month", names: MONTH_NAMES }),
    daysOfWeek: parseField({
      value: dayOfWeek,
      min: 0,
      max: 7,
      field: "weekday",
      names: DAY_NAMES,
      normalize: (v) => v % 7,
    }),
    dayOfMonthRestricted: !dayOfMonth.startsWith("*"),
    dayOfWeekRestricted: !dayOfWeek.startsWith("*"),
  }
}

export function cronProblem(expression: string): CronProblem | null {
  try {
    parseCron(expression)
    return null
  } catch (err) {
    if (err instanceof CronError) return err.problem
    throw err
  }
}

export const isValidCron = (expression: string): boolean => cronProblem(expression) === null

interface LocalDay {
  year: number
  month: number
  day: number
}

function instantOf(d: LocalDay, hour: number, minute: number): number {
  return new Date(d.year, d.month - 1, d.day, hour, minute, 0, 0).getTime()
}

function wallTimeMatches(ms: number, d: LocalDay, hour: number, minute: number): boolean {
  const at = new Date(ms)
  return (
    at.getFullYear() === d.year &&
    at.getMonth() + 1 === d.month &&
    at.getDate() === d.day &&
    at.getHours() === hour &&
    at.getMinutes() === minute
  )
}

function instantsOf(d: LocalDay, hour: number, minute: number): readonly number[] {
  const first = instantOf(d, hour, minute)
  if (!wallTimeMatches(first, d, hour, minute)) return [first]
  const second = first + 60 * 60_000
  return wallTimeMatches(second, d, hour, minute) ? [first, second] : [first]
}

function localDayOf(ms: number): LocalDay {
  const d = new Date(ms)
  return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() }
}

function shiftDay(d: LocalDay, delta: number): LocalDay {
  return localDayOf(new Date(d.year, d.month - 1, d.day + delta, 12, 0, 0, 0).getTime())
}

function dayMatches(rule: ParsedCron, d: LocalDay): boolean {
  if (!rule.months.has(d.month)) return false
  const domMatch = rule.daysOfMonth.has(d.day)
  const dowMatch = rule.daysOfWeek.has(new Date(d.year, d.month - 1, d.day).getDay())
  if (rule.dayOfMonthRestricted && rule.dayOfWeekRestricted) return domMatch || dowMatch
  return domMatch && dowMatch
}

export function cronMatches(rule: ParsedCron, timeMs: number): boolean {
  const d = new Date(timeMs)
  if (!rule.minutes.has(d.getMinutes())) return false
  if (!rule.hours.has(d.getHours())) return false
  return dayMatches(rule, localDayOf(timeMs))
}

function floorToMinute(ms: number): number {
  return ms - (ms % MINUTE_MS)
}

function sorted(values: ReadonlySet<number>, direction: 1 | -1): number[] {
  return [...values].sort((a, b) => (a - b) * direction)
}

export function nextCronAfter(expression: string, afterMs: number): number {
  const rule = parseCron(expression)
  const hours = sorted(rule.hours, 1)
  const minutes = sorted(rule.minutes, 1)
  const from = new Date(floorToMinute(afterMs) + MINUTE_MS)
  let day = localDayOf(from.getTime())
  let fromHour = from.getHours()
  let fromMinute = from.getMinutes()
  for (let i = 0; i < SCAN_DAYS; i++) {
    if (dayMatches(rule, day)) {
      for (const hour of hours) {
        if (hour < fromHour) continue
        for (const minute of minutes) {
          if (hour === fromHour && minute < fromMinute) continue
          for (const at of instantsOf(day, hour, minute)) if (at > afterMs) return at
        }
        if (!rule.repeatsWithClock) continue
        for (const minute of minutes) {
          const again = instantsOf(day, hour, minute)[1]
          if (again !== undefined && again > afterMs) return again
        }
      }
    }
    day = shiftDay(day, 1)
    fromHour = 0
    fromMinute = 0
  }
  throw new Error(`cron expression never matches: ${expression}`)
}

export function nextCronRuns(expression: string, afterMs: number, count: number): number[] {
  const runs: number[] = []
  try {
    while (runs.length < count) runs.push(nextCronAfter(expression, runs.at(-1) ?? afterMs))
  } catch (err) {
    if (cronProblem(expression)) throw err
  }
  return runs
}

export function latestCronAtOrBefore(expression: string, nowMs: number, notBeforeMs: number): number | null {
  if (nowMs < notBeforeMs) return null
  const rule = parseCron(expression)
  const hours = sorted(rule.hours, -1)
  const minutes = sorted(rule.minutes, -1)
  const from = new Date(floorToMinute(nowMs))
  let day = localDayOf(from.getTime())
  let fromHour = from.getHours()
  for (let i = 0; i < SCAN_DAYS; i++) {
    if (instantOf(shiftDay(day, 1), 0, 0) <= notBeforeMs) return null
    if (dayMatches(rule, day)) {
      for (const hour of hours) {
        if (hour > fromHour) continue
        for (const minute of rule.repeatsWithClock ? minutes : []) {
          const again = instantsOf(day, hour, minute)[1]
          if (again !== undefined && again <= nowMs) return again >= notBeforeMs ? again : null
        }
        for (const minute of minutes) {
          for (const at of instantsOf(day, hour, minute).slice().reverse()) {
            if (at > nowMs) continue
            return at >= notBeforeMs ? at : null
          }
        }
      }
    }
    day = shiftDay(day, -1)
    fromHour = 23
  }
  return null
}

export function countCronBetween(expression: string, fromMs: number, beforeMs: number, cap = 500): number {
  if (!(fromMs < beforeMs)) return 0
  let count = 0
  let cursor = fromMs - 1
  while (count < cap) {
    let at: number
    try {
      at = nextCronAfter(expression, cursor)
    } catch {
      return count
    }
    if (at >= beforeMs) return count
    count += 1
    cursor = at
  }
  return count
}
