import { locale } from "./i18n/index.ts"

type At = number | string | Date
const tag = (): string => (locale.get() === "zh" ? "zh-CN" : "en-US")
const time = () => ({ hour: locale.get() === "zh" ? "2-digit" : "numeric", minute: "2-digit" }) as const
const DAY = { month: "short", day: "numeric" } as const

export const clock = (at: At): string => new Date(at).toLocaleTimeString(tag(), time())
export const clockSeconds = (at: At): string => new Date(at).toLocaleTimeString(tag(), { ...time(), second: "2-digit" })
export const day = (at: At): string => new Date(at).toLocaleDateString(tag(), DAY)
export const dayClock = (at: At): string => new Date(at).toLocaleString(tag(), { ...DAY, ...time() })
export const weekdayClock = (at: At): string => new Date(at).toLocaleString(tag(), { weekday: "short", ...time() })
export const weekdayDayClock = (at: At): string =>
  new Date(at).toLocaleString(tag(), { weekday: "short", ...DAY, ...time() })
