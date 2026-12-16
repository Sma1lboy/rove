import { en as settingsEn, zh as settingsZh } from "@sma1lboy/rove-core/i18n/messages/settings.ts"
import { en as tasksEn, zh as tasksZh } from "@sma1lboy/rove-core/i18n/messages/tasks.ts"
import { tFrom } from "../i18n/index.ts"

const SETTINGS = { en: settingsEn, zh: settingsZh }
const TASKS = { en: tasksEn, zh: tasksZh }

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

export function ts(key: string, params?: Record<string, string | number>): string {
  return capital(tFrom(SETTINGS, key, params))
    .replaceAll("...", "…")
    .replaceAll("**", "")
}

export function tt(key: string, params?: Record<string, string | number>): string {
  return capital(tFrom(TASKS, key, params))
}
