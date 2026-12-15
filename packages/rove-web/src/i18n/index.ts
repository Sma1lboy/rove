import { createStore, useStore } from "../store.ts"
import * as artifact from "./artifact.ts"
import * as bots from "./bots.ts"
import * as browserImport from "./browser-import.ts"
import * as chat from "./chat.ts"
import * as compare from "./compare.ts"
import * as context from "./context.ts"
import * as dialogs from "./dialogs.ts"
import * as enginePicker from "./engine-picker.ts"
import * as guest from "./guest.ts"
import * as machines from "./machines.ts"
import * as mods from "./mods.ts"
import * as pairing from "./pairing.ts"
import * as panel from "./panel.ts"
import * as prompts from "./prompts.ts"
import * as rail from "./rail.ts"
import * as review from "./review.ts"
import * as runLog from "./run-log.ts"
import * as settings from "./settings.ts"
import * as snapshot from "./snapshot.ts"
import * as transcript from "./transcript.ts"
import * as usage from "./usage.ts"
import * as voice from "./voice.ts"
import * as workspace from "./workspace.ts"

export type Locale = "en" | "zh"

const parts = [
  rail,
  workspace,
  dialogs,
  enginePicker,
  panel,
  settings,
  compare,
  prompts,
  runLog,
  usage,
  transcript,
  machines,
  artifact,
  review,
  context,
  voice,
  mods,
  pairing,
  guest,
  browserImport,
  bots,
  chat,
  snapshot,
]

export const en = Object.assign({}, ...parts.map((part) => part.en)) as typeof rail.en &
  typeof mods.en &
  typeof workspace.en &
  typeof dialogs.en &
  typeof enginePicker.en &
  typeof panel.en &
  typeof settings.en &
  typeof compare.en &
  typeof prompts.en &
  typeof runLog.en &
  typeof usage.en &
  typeof transcript.en &
  typeof machines.en &
  typeof artifact.en &
  typeof review.en &
  typeof context.en &
  typeof voice.en &
  typeof pairing.en &
  typeof guest.en &
  typeof browserImport.en &
  typeof bots.en &
  typeof chat.en &
  typeof snapshot.en
export const zh: typeof en = Object.assign({}, ...parts.map((part) => part.zh))

const CATALOGS: Record<Locale, typeof en> = { en, zh }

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

function syncDocumentLang(): void {
  const root = typeof document === "undefined" ? undefined : document.documentElement
  if (root) root.lang = locale.get() === "zh" ? "zh-CN" : "en"
}
syncDocumentLang()
locale.subscribe(syncDocumentLang)

function lookup(tree: unknown, key: string): string | undefined {
  let node = tree
  for (const part of key.split(".")) {
    if (!node || typeof node !== "object" || !(part in node)) return undefined
    node = Reflect.get(node, part)
  }
  return typeof node === "string" ? node : undefined
}

type Params = Record<string, string | number>

function fill(text: string, params?: Params): string {
  return params ? text.replace(/\{(\w+)\}/g, (match, name: string) => String(params[name] ?? match)) : text
}

export function t(key: string, params?: Params): string {
  const one = params?.count === 1 ? `${key}One` : null
  const text = (one && (lookup(CATALOGS[locale.get()], one) ?? lookup(en, one))) || lookup(CATALOGS[locale.get()], key)
  return fill(text ?? lookup(en, key) ?? key, params)
}

export function tFrom(catalogs: Record<Locale, unknown>, key: string, params?: Params): string {
  return fill(lookup(catalogs[locale.get()], key) ?? lookup(catalogs.en, key) ?? key, params)
}

export function useLocale(): Locale {
  return useStore(locale)
}
