import { createStore, useStore } from "../store.ts"
import type { CopyNamespace, TuiCatalog, WebCatalog } from "./catalogs/en.ts"
import { seedCatalogs } from "./catalogs/seed.ts"

export type Locale = "en" | "zh"

const seeded = seedCatalogs()

export const en: WebCatalog = seeded?.en ?? ({} as WebCatalog)
export const zh: WebCatalog = seeded?.zh ?? ({} as WebCatalog)

const CATALOGS: Partial<Record<Locale, WebCatalog>> = seeded ? { en: seeded.en, zh: seeded.zh } : {}
const TUI_CATALOGS: Partial<Record<Locale, TuiCatalog>> = seeded ? { en: seeded.tuiEn, zh: seeded.tuiZh } : {}
const loading: Partial<Record<Locale, Promise<void>>> = {}
const catalogVersion = createStore(seeded ? 1 : 0)

function lastKnownLocale(): Locale {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem("rove.prefs") ?? "null")
    if (raw && typeof raw === "object" && "prefs" in raw) {
      const prefs = raw.prefs
      if (prefs && typeof prefs === "object" && "locale" in prefs && (prefs.locale === "en" || prefs.locale === "zh")) {
        return prefs.locale
      }
    }
  } catch {}
  return globalThis.navigator?.language?.toLowerCase().startsWith("zh") ? "zh" : "en"
}

export const locale = createStore<Locale>(lastKnownLocale())

export function ensureLocale(lang: Locale): Promise<void> {
  if (CATALOGS[lang] && TUI_CATALOGS[lang]) return Promise.resolve()
  const existing = loading[lang]
  if (existing) return existing
  const task = (
    lang === "zh"
      ? import("./catalogs/zh.ts").then((m) => {
          CATALOGS.zh = m.zh
          TUI_CATALOGS.zh = m.tuiZh
        })
      : import("./catalogs/en.ts").then((m) => {
          CATALOGS.en = m.en
          TUI_CATALOGS.en = m.tuiEn
        })
  ).then(
    () => {
      delete loading[lang]
      catalogVersion.set(catalogVersion.get() + 1)
    },
    (err) => {
      delete loading[lang]
      throw err
    },
  )
  loading[lang] = task
  return task
}

function syncDocumentLang(): void {
  const current = locale.get()
  const root = typeof document === "undefined" ? undefined : document.documentElement
  if (root) root.lang = current === "zh" ? "zh-CN" : "en"
  if (!CATALOGS[current]) void ensureLocale(current).catch(() => {})
}
syncDocumentLang()
locale.subscribe(syncDocumentLang)

export function lookup(tree: unknown, key: string): string | undefined {
  let node = tree
  for (const part of key.split(".")) {
    if (!node || typeof node !== "object" || !(part in node)) return undefined
    node = Reflect.get(node, part)
  }
  return typeof node === "string" ? node : undefined
}

export function lookupTui(ns: CopyNamespace, key: string): string | undefined {
  const current = TUI_CATALOGS[locale.get()]?.[ns]
  const fallback = TUI_CATALOGS.en?.[ns]
  return lookup(current, key) ?? lookup(fallback, key)
}

export function tuiCopy<N extends CopyNamespace>(ns: N): TuiCatalog[N] {
  const loaded = TUI_CATALOGS[locale.get()] ?? TUI_CATALOGS.en ?? TUI_CATALOGS.zh
  if (!loaded) throw new Error("tuiCopy before ensureLocale")
  return loaded[ns]
}

type Params = Record<string, string | number>

function fill(text: string, params?: Params): string {
  return params ? text.replace(/\{(\w+)\}/g, (match, name: string) => String(params[name] ?? match)) : text
}

export function t(key: string, params?: Params): string {
  const active = CATALOGS[locale.get()]
  const fallback = CATALOGS.en
  const one = params?.count === 1 ? `${key}One` : null
  const text = (one && (lookup(active, one) ?? lookup(fallback, one))) || lookup(active, key)
  return fill(text ?? lookup(fallback, key) ?? key, params)
}

export function tTui(ns: CopyNamespace, key: string, params?: Params): string {
  return fill(lookupTui(ns, key) ?? key, params)
}

export function tFrom(catalogs: Record<Locale, unknown>, key: string, params?: Params): string {
  return fill(lookup(catalogs[locale.get()], key) ?? lookup(catalogs.en, key) ?? key, params)
}

export function useLocale(): Locale {
  useStore(catalogVersion)
  return useStore(locale)
}
