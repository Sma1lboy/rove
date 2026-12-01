import { en as settingsEn, zh as settingsZh } from "@sma1lboy/rove-core/i18n/messages/settings.ts"
import { en as tasksEn, zh as tasksZh } from "@sma1lboy/rove-core/i18n/messages/tasks.ts"
import { tFrom } from "./i18n/index.ts"

const SETTINGS = { en: settingsEn, zh: settingsZh }
const TASKS = { en: tasksEn, zh: tasksZh }

export function ts(key: string, params?: Record<string, string | number>): string {
  return tFrom(SETTINGS, key, params)
}

export function tt(key: string, params?: Record<string, string | number>): string {
  return tFrom(TASKS, key, params)
}
