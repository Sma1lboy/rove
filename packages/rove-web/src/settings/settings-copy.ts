import { tTui } from "../i18n/index.ts"

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

export function ts(key: string, params?: Record<string, string | number>): string {
  return capital(tTui("settings", key, params))
    .replaceAll("...", "…")
    .replaceAll("**", "")
}

export function tt(key: string, params?: Record<string, string | number>): string {
  return capital(tTui("tasks", key, params))
}
