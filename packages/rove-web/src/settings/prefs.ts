import type { BridgeClient } from "../bridge.ts"
import { browserLocale, locale } from "../i18n/index.ts"
import type { WorkspaceViews } from "../rail/rail-views.ts"
import type { SortMode } from "../rail/rail.ts"
import { createStore, useStore } from "../store.ts"
import { toast } from "../ui.ts"

export interface Prefs {
  readonly locale: "en" | "zh"
  readonly themeLight: string
  readonly themeDark: string
  readonly themeMode: "dark" | "light" | "auto"
  readonly transparent: boolean
  readonly focusAccent: "primary" | "success" | "info"
  readonly splitStyle: string
  readonly railFold: "glyphs" | "initials" | "hairline"
  readonly workingBorder: "flow" | "still"
  readonly taskColors: "on" | "off"
  readonly glyphSet: "braille" | "starburst" | "ascii"
  readonly colorblind: "on" | "off"
  readonly runningTitle: "shimmer" | "still"
  readonly statusMark: "engine" | "both" | "dots"
  readonly statusMarkNoticeSeen: boolean
  readonly statusGlyph: "dots" | "moon"
  readonly sessionWave: boolean
  readonly railFoldShowsActive: boolean
  readonly monoFont: string
  readonly uiFont: string
  readonly termFontSize: number
  readonly uiFontSize: number
  readonly termFontWeight: 400 | 500 | 600
  readonly termLineHeight: number
  readonly termLetterSpacing: number
  readonly fontLigatures: boolean
  readonly termCursorStyle: "block" | "bar" | "underline"
  readonly termCursorBlink: boolean
  readonly railRowHeight: number
  readonly railSort: SortMode
  readonly railGroup: "project" | "state" | "latest"
  readonly railViews: WorkspaceViews
  readonly railFarBots: boolean
  readonly railPins: readonly string[]
  readonly railHidden: readonly string[]
  readonly toast: boolean
  readonly sound: boolean
  readonly soundVolume: number
  readonly crossTask: boolean
  readonly finishedAlerts: boolean
  readonly keyHints: boolean
  readonly autoContinue: boolean
  readonly editorKind: string
  readonly worktreeBase: "default" | "nextToProject" | "custom"
  readonly scrollbackRows: number
  readonly termEngine: "xterm" | "ghostty"
  readonly termEngineNoticeSeen: boolean
  readonly settingsStyle: "window" | "page"
  readonly worktreeCustom: string
  readonly shell: string
  readonly tabStrip: "always" | "multipleOnly" | "never"
  readonly usageShow: "used" | "left"
  readonly usageMaskNames: boolean
  readonly prefixTap: "local" | "guide"
  readonly remoteProjects: boolean
  readonly autoStatus: boolean
  readonly dispatcher: boolean
  readonly updateChannel: "latest" | "next" | "nightly"
  readonly updateNotify: boolean
  readonly permissionBypass: boolean
  readonly directLink: boolean
}

export type PrefKey = keyof Prefs

export interface ThemeEntry {
  readonly name: string
  readonly bundled: boolean
  readonly fontFamily?: string
  readonly mode?: "dark" | "light"
  readonly dark: Readonly<Record<string, string>>
  readonly light: Readonly<Record<string, string>>
}

export interface GlyphSet {
  readonly spinner: readonly string[]
  readonly idle: string
  readonly unseen: string
  readonly needsInput: string
  readonly attention: string
  readonly running: string
  readonly done: string
  readonly rateLimited: string
  readonly dead: string
  readonly routineFailed: string
  readonly subagent: string
  readonly conflict: string
  readonly checksFailing: string
  readonly checksPassing: string
}

export type Options = Readonly<Record<string, readonly (string | number | boolean)[] | { min: number; max: number }>>

export interface PrefsState {
  readonly loaded: boolean
  readonly prefs: Prefs
  readonly options: Options
  readonly info: {
    readonly editorCustomSet: boolean
    readonly worktreeCustomPath: string
    readonly shells?: readonly string[]
    readonly shellDefault?: string
    readonly directAsks?: boolean
  }
  readonly themes: readonly ThemeEntry[]
  readonly glyphSets: Readonly<Record<string, GlyphSet>>
}

type SentPrefs = Omit<Prefs, "locale"> & { readonly locale: Prefs["locale"] | "" }

interface PrefsReply {
  readonly prefs: SentPrefs
  readonly options: Options
  readonly info: PrefsState["info"]
  readonly themes: readonly ThemeEntry[]
  readonly glyphSets: PrefsState["glyphSets"]
}

const CACHE_KEY = "rove.prefs"

const DEFAULTS: Prefs = {
  locale: "en",
  themeLight: "claude",
  themeDark: "claude",
  themeMode: "dark",
  transparent: true,
  focusAccent: "primary",
  splitStyle: "line",
  railFold: "glyphs",
  workingBorder: "flow",
  taskColors: "on",
  glyphSet: "braille",
  colorblind: "off",
  runningTitle: "shimmer",
  statusMark: "both",
  statusMarkNoticeSeen: true,
  statusGlyph: "dots",
  sessionWave: true,
  railFoldShowsActive: true,
  monoFont: "",
  uiFont: "",
  termFontSize: 15,
  uiFontSize: 14,
  termFontWeight: 400,
  termLineHeight: 115,
  termLetterSpacing: 0,
  fontLigatures: true,
  termCursorStyle: "block",
  termCursorBlink: true,
  railRowHeight: 32,
  railSort: "recent",
  railGroup: "project",
  railViews: {},
  railFarBots: false,
  railPins: [],
  railHidden: [],
  toast: true,
  sound: true,
  soundVolume: 0.4,
  crossTask: true,
  finishedAlerts: true,
  keyHints: true,
  autoContinue: true,
  editorKind: "auto",
  worktreeBase: "default",
  scrollbackRows: 1000,
  termEngine: "ghostty",
  termEngineNoticeSeen: true,
  settingsStyle: "window",
  worktreeCustom: "",
  shell: "",
  tabStrip: "never",
  usageShow: "used",
  usageMaskNames: false,
  prefixTap: "local",
  remoteProjects: false,
  autoStatus: false,
  dispatcher: false,
  updateChannel: "latest",
  updateNotify: true,
  permissionBypass: true,
  directLink: false,
}

function cached(): PrefsState {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "null")
    if (raw && typeof raw === "object" && "prefs" in raw && "themes" in raw) {
      const cache = raw as PrefsState
      return { ...cache, prefs: { ...DEFAULTS, ...cache.prefs }, loaded: true }
    }
  } catch {}
  return {
    loaded: false,
    prefs: { ...DEFAULTS, locale: locale.get() },
    options: {},
    info: { editorCustomSet: false, worktreeCustomPath: "" },
    themes: [],
    glyphSets: {},
  }
}

export const prefsStore = createStore<PrefsState>(cached())

function syncLocale(prefs: Prefs): void {
  if (prefs.locale === "en" || prefs.locale === "zh") locale.set(prefs.locale)
}
syncLocale(prefsStore.get().prefs)

interface Waiting {
  readonly seq: number
  readonly value: unknown
  confirmed: unknown
}
const waiting = new Map<PrefKey, Waiting>()
let seq = 0

const held = (): Partial<Prefs> => Object.fromEntries([...waiting].map(([key, w]) => [key, w.value])) as Partial<Prefs>

function accept(reply: PrefsReply): void {
  const next: PrefsState = {
    loaded: true,
    prefs: { ...DEFAULTS, ...reply.prefs, locale: reply.prefs.locale || browserLocale(), ...held() },
    options: reply.options,
    info: reply.info,
    themes: reply.themes,
    glyphSets: reply.glyphSets,
  }
  prefsStore.set(next)
  syncLocale(next.prefs)
  localStorage.setItem(CACHE_KEY, JSON.stringify(next))
}

let page: BridgeClient | null = null

export async function loadPrefs(client: BridgeClient): Promise<void> {
  page = client
  accept(await client.request<PrefsReply>("prefs.get"))
}

export interface SetPrefOptions {
  readonly optimistic?: boolean
  readonly onError?: (err: unknown) => void
}

export async function setPref<K extends PrefKey>(
  client: BridgeClient,
  key: K,
  value: Prefs[K],
  options?: SetPrefOptions,
): Promise<void> {
  const optimistic = options?.optimistic !== false
  const mine = ++seq
  if (optimistic) {
    const before = prefsStore.get()
    const confirmed = waiting.has(key) ? waiting.get(key)?.confirmed : before.prefs[key]
    waiting.set(key, { seq: mine, value, confirmed })
    prefsStore.set({ ...before, prefs: { ...before.prefs, [key]: value } })
    syncLocale(prefsStore.get().prefs)
  }
  try {
    const reply = await client.request<{ prefs: SentPrefs }>("prefs.set", { key, value })
    const latest = waiting.get(key)
    if (latest?.seq === mine) waiting.delete(key)
    else if (latest) latest.confirmed = value
    accept({ ...prefsStore.get(), prefs: reply.prefs })
  } catch (err) {
    const latest = waiting.get(key)
    if (latest?.seq === mine) {
      waiting.delete(key)
      const now = prefsStore.get()
      prefsStore.set({ ...now, prefs: { ...now.prefs, [key]: latest.confirmed as Prefs[K] } })
      syncLocale(prefsStore.get().prefs)
    }
    if (options?.onError) options.onError(err)
    else toast(err instanceof Error ? err.message : String(err), "error")
  }
}

export function savePref<K extends PrefKey>(key: K, value: Prefs[K]): void {
  if (page) return void setPref(page, key, value)
  const now = prefsStore.get()
  prefsStore.set({ ...now, prefs: { ...now.prefs, [key]: value } })
}

export function usePrefs(): PrefsState {
  return useStore(prefsStore)
}

export function choicesOf(state: PrefsState, key: PrefKey): readonly (string | number | boolean)[] {
  const options = state.options[key]
  return Array.isArray(options) ? options : []
}
