export const LOCALES = [
  { id: "en", label: "English", intl: "en-US" },
  { id: "zh", label: "中文", intl: "zh-CN" },
] as const

export type LocaleId = (typeof LOCALES)[number]["id"]

export const DEFAULT_LOCALE: LocaleId = "en"

export function isLocaleId(value: unknown): value is LocaleId {
  return typeof value === "string" && LOCALES.some((l) => l.id === value)
}
