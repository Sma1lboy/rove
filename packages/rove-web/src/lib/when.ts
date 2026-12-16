import { locale } from "../i18n/index.ts"

type At = number | string | Date
const tag = (): string => (locale.get() === "zh" ? "zh-CN" : "en-US")
const TIME = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const
const DAY = { month: "short", day: "numeric" } as const

export const clock = (at: At): string => new Date(at).toLocaleTimeString(tag(), TIME)
export const clockSeconds = (at: At): string => new Date(at).toLocaleTimeString(tag(), { ...TIME, second: "2-digit" })
export const day = (at: At): string => new Date(at).toLocaleDateString(tag(), DAY)
export const dayClock = (at: At): string => new Date(at).toLocaleString(tag(), { ...DAY, ...TIME })
export const weekdayClock = (at: At): string => new Date(at).toLocaleString(tag(), { weekday: "short", ...TIME })
export const weekdayDayClock = (at: At): string =>
  new Date(at).toLocaleString(tag(), { weekday: "short", ...DAY, ...TIME })
