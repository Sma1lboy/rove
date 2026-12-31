import { importLocaleAgain, requireChunk, retryChunk } from "../lib/chunk-load.ts"
import { createStore, useStore } from "../store.ts"
import type { CopyNamespace, TuiCatalog, WebCatalog } from "./catalogs/en.ts"
import { seedCatalogs } from "./catalogs/seed.ts"
import { type TuiBase, tuiBaseEn } from "./catalogs/tui-base.ts"

export type Locale = "en" | "zh"

const seeded = seedCatalogs()

export const en: WebCatalog = seeded?.en ?? ({} as WebCatalog)
export const zh: WebCatalog = seeded?.zh ?? ({} as WebCatalog)

const CATALOGS: Partial<Record<Locale, WebCatalog>> = seeded ? { en: seeded.en, zh: seeded.zh } : {}
const TUI_CATALOGS: Partial<Record<Locale, TuiCatalog>> = seeded ? { en: seeded.tuiEn, zh: seeded.tuiZh } : {}
const loading: Partial<Record<Locale, Promise<void>>> = {}
const RETRY_MS = [1000, 3000]

export const failedLocale = createStore<Locale | null>(null)
const catalogVersion = createStore(seeded ? 1 : 0)

export const browserLocale = (): Locale =>
  globalThis.navigator?.language?.toLowerCase().startsWith("zh") ? "zh" : "en"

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
  return browserLocale()
}

export const locale = createStore<Locale>(lastKnownLocale())
export const wording = createStore<"setUp" | null>(null)

async function loadCatalog(lang: Locale, attempt = 0): Promise<void> {
  if (lang === "zh") {
    const m = attempt
      ? ((await importLocaleAgain("zh")) as typeof import("./catalogs/zh.ts"))
      : await requireChunk(import("./catalogs/zh.ts"))
    CATALOGS.zh = m.zh
    TUI_CATALOGS.zh = m.tuiZh
  } else {
    const m = attempt
      ? ((await importLocaleAgain("en")) as typeof import("./catalogs/en.ts"))
      : await requireChunk(import("./catalogs/en.ts"))
    CATALOGS.en = m.en
    TUI_CATALOGS.en = { ...tuiBaseEn, ...m.tuiEn }
  }
  catalogVersion.set(catalogVersion.get() + 1)
}

export function ensureLocale(lang: Locale, delays: readonly number[] = RETRY_MS): Promise<void> {
  if (CATALOGS[lang]) return Promise.resolve()
  const existing = loading[lang]
  if (existing) return existing
  const task = retryChunk((attempt) => loadCatalog(lang, attempt), delays)
    .then(
      () => failedLocale.set(null),
      async (err) => {
        failedLocale.set(lang)
        const other = lang === "zh" ? "en" : "zh"
        if (!CATALOGS[other]) await retryChunk(() => loadCatalog(other), []).catch(() => {})
        throw err
      },
    )
    .finally(() => {
      delete loading[lang]
    })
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

const worded = (key: string): string | undefined => {
  const own = wording.get()
  return own ? lookup(CATALOGS[locale.get()], `${own}.${key}`) : undefined
}

export function lookupTui(ns: CopyNamespace, key: string): string | undefined {
  const current = TUI_CATALOGS[locale.get()]?.[ns]
  const fallback = (TUI_CATALOGS.en ?? TUI_CATALOGS.zh)?.[ns] ?? Reflect.get(tuiBaseEn, ns)
  return worded(`${ns}.${key}`) ?? lookup(current, key) ?? lookup(fallback, key)
}

export function tuiCopy<N extends keyof TuiBase>(ns: N): TuiBase[N] {
  return TUI_CATALOGS[locale.get()]?.[ns] ?? tuiBaseEn[ns]
}

type Params = Record<string, string | number>

function fill(text: string, params?: Params): string {
  return params ? text.replace(/\{(\w+)\}/g, (match, name: string) => String(params[name] ?? match)) : text
}

export function t(key: string, params?: Params): string {
  const active = CATALOGS[locale.get()]
  const fallback = CATALOGS.en ?? CATALOGS.zh
  const one = params?.count === 1 ? `${key}One` : null
  const text = worded(key) || (one && (lookup(active, one) ?? lookup(fallback, one))) || lookup(active, key)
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
  useStore(wording)
  return useStore(locale)
}
