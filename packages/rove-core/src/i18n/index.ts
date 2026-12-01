import { type ReadableState, createStateCell } from "../lib/external-store"
import { CATALOGS, DEFAULT_LOCALE, LOCALES, type LocaleId } from "./catalog"
import { interpolate, lookup, lookupKeys } from "./lookup"

export type { LocaleId } from "./catalog"

const langState = createStateCell<LocaleId>(DEFAULT_LOCALE)

export function setLocaleLang(lang: LocaleId): void {
  if (CATALOGS[lang]) langState.set(lang)
}

export function currentLang(): LocaleId {
  return langState.get()
}

export function intlLocale(): string {
  return LOCALES.find((locale) => locale.id === langState.get())?.intl ?? "en-US"
}

export function localeState(): ReadableState<LocaleId> {
  return langState
}

const pluginNamespaces = new Set<string>()

export function registerMessages(
  namespace: string,
  messages: { readonly en: Record<string, unknown>; readonly zh?: Record<string, unknown> },
): void {
  const en = CATALOGS.en as unknown as Record<string, unknown>
  const zh = CATALOGS.zh as unknown as Record<string, unknown>
  if (namespace in en && !pluginNamespaces.has(namespace)) {
    throw new Error(`i18n namespace "${namespace}" belongs to the host`)
  }
  pluginNamespaces.add(namespace)
  en[namespace] = messages.en
  if (messages.zh) zh[namespace] = messages.zh
  else delete zh[namespace]
}

export function t(key: string, params?: Record<string, string | number>): string {
  const lang = langState.get()
  const resolved = lookup(CATALOGS[lang], key) ?? lookup(CATALOGS.en, key) ?? key
  return interpolate(resolved, params)
}

export function tKeys(group: "category" | "desc", key: string): string {
  const lang = langState.get()
  return lookupKeys(CATALOGS[lang], group, key) ?? lookupKeys(CATALOGS.en, group, key) ?? key
}
