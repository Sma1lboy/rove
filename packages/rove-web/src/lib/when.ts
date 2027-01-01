import { relativeAgo } from "@sma1lboy/rove-core/lib/pure/display/relative-time.ts"
import { locale } from "../i18n/index.ts"

type At = number | string | Date
const tag = (): string => (locale.get() === "zh" ? "zh-CN" : "en-US")
const TIME = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const
const DAY = { month: "short", day: "numeric" } as const
const DAY_YEAR = { ...DAY, year: "numeric" } as const
const DAY_MS = 86_400_000
const HALF_YEAR_MS = 180 * DAY_MS

export const clock = (at: At): string => new Date(at).toLocaleTimeString(tag(), TIME)
export const clockSeconds = (at: At): string => new Date(at).toLocaleTimeString(tag(), { ...TIME, second: "2-digit" })
export const day = (at: At, now = Date.now()): string =>
  new Date(at).toLocaleDateString(tag(), needsYear(at, now) ? DAY_YEAR : DAY)
export const dayClock = (at: At): string =>
  new Date(at).toLocaleString(tag(), { ...(needsYear(at) ? DAY_YEAR : DAY), ...TIME })
export const weekdayClock = (at: At): string => new Date(at).toLocaleString(tag(), { weekday: "short", ...TIME })
export const weekdayDayClock = (at: At, timeZone?: string, year = false): string =>
  new Date(at).toLocaleString(tag(), { weekday: "short", ...(year ? DAY_YEAR : DAY), ...TIME, timeZone })
export const ago = (at: At, now = Date.now()): string => relativeAgo(new Date(at).getTime(), tag(), now)
type Unit = "second" | "minute" | "hour" | "day"
export const span = (count: number, unit: Unit): string =>
  new Intl.NumberFormat(tag(), { style: "unit", unit, unitDisplay: "narrow" })
    .format(count)
    .replace(/(\d)(?=\p{Script=Han})/u, "$1 ")
export const spans = (big: readonly [number, Unit], small: readonly [number, Unit]): string =>
  locale.get() === "zh" ? `${span(...big)} ${span(...small)}` : `${span(...big)}${span(...small).padStart(3, "0")}`
export const sundayBasedWeekday = (weekday: number): string =>
  new Date(Date.UTC(2023, 0, 1 + weekday)).toLocaleDateString(tag(), { weekday: "short", timeZone: "UTC" })

export const isFarRun = (at: At, now = Date.now()): boolean => new Date(at).getTime() - now >= DAY_MS
export const needsYear = (at: At, now = Date.now()): boolean => Math.abs(new Date(at).getTime() - now) >= HALF_YEAR_MS
export const nextRunLabel = (at: At, now = Date.now()): string => {
  const ms = new Date(at).getTime() - now
  if (ms < DAY_MS) return clock(at)
  const date = ms < 6 * DAY_MS ? new Date(at).toLocaleDateString(tag(), { weekday: "short" }) : day(at, now)
  return `${date} ${clock(at)}`
}
