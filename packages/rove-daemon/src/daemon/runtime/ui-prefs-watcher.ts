import { readFileSync } from "node:fs"
import { basename } from "node:path"
import { startFileWatchTrigger } from "../automations/file-watch-trigger.ts"
import type { UiPrefsPayload } from "../contracts/protocol.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { defaultUiPrefsStatePath } from "../infra/product-paths.ts"
import type { DaemonEventBus } from "./event-bus.ts"

export const DEFAULT_UI_PREFS_DEBOUNCE_MS = 200

const FOCUS_ACCENT_SLOT_NAMES = ["primary", "success", "info"] as const

const THEME_MODE_NAMES = ["dark", "light", "auto"] as const

export { defaultUiPrefsStatePath }

export function readUiPrefsFromStateFile(statePath: string): UiPrefsPayload {
  let parsed: Record<string, unknown> = {}
  try {
    const raw = JSON.parse(readFileSync(statePath, "utf8")) as unknown
    if (raw && typeof raw === "object" && !Array.isArray(raw)) parsed = raw as Record<string, unknown>
  } catch {}
  const name = (key: string) => {
    const value = parsed[key]
    return typeof value === "string" && value.length > 0 ? value : null
  }
  const theme = name("activeTheme")
  const themeLight = name("theme.light")
  const themeDark = name("theme.dark")
  const themeMode =
    typeof parsed.themeMode === "string" && (THEME_MODE_NAMES as readonly string[]).includes(parsed.themeMode)
      ? parsed.themeMode
      : null
  const transparentBackground = parsed.transparentBackground !== false
  const focusAccent =
    typeof parsed.focusAccent === "string" &&
    (FOCUS_ACCENT_SLOT_NAMES as readonly string[]).includes(parsed.focusAccent)
      ? parsed.focusAccent
      : null
  const sortMode =
    parsed.activeSortMode === "recent" || parsed.activeSortMode === "attention" || parsed.activeSortMode === "name"
      ? parsed.activeSortMode
      : "default"
  const keysCollapsed = parsed["tasksPane.keysCollapsed"] === true
  const projectFilter =
    typeof parsed["tasksPane.projectFilter"] === "string" && parsed["tasksPane.projectFilter"].length > 0
      ? parsed["tasksPane.projectFilter"]
      : null
  const locale = typeof parsed.locale === "string" && parsed.locale.length > 0 ? parsed.locale : "en"
  return {
    theme,
    themeLight,
    themeDark,
    themeMode,
    transparentBackground,
    focusAccent,
    locale,
    sortMode,
    keysCollapsed,
    projectFilter,
  }
}

function samePrefs(a: UiPrefsPayload, b: UiPrefsPayload): boolean {
  return (
    a.theme === b.theme &&
    a.themeLight === b.themeLight &&
    a.themeDark === b.themeDark &&
    a.themeMode === b.themeMode &&
    a.transparentBackground === b.transparentBackground &&
    a.focusAccent === b.focusAccent &&
    a.locale === b.locale &&
    a.sortMode === b.sortMode &&
    a.keysCollapsed === b.keysCollapsed &&
    a.projectFilter === b.projectFilter
  )
}

export interface UiPrefsWatcherOptions {
  readonly statePath?: string
  readonly debounceMs?: number
}

export function startUiPrefsWatcher(bus: DaemonEventBus, options: UiPrefsWatcherOptions = {}): () => void {
  const debounceMs = options.debounceMs ?? DEFAULT_UI_PREFS_DEBOUNCE_MS
  if (debounceMs <= 0) return () => {}
  const statePath = options.statePath ?? defaultUiPrefsStatePath()
  const stateFile = basename(statePath)

  let last: UiPrefsPayload | null = null

  const publishIfChanged = (): void => {
    try {
      const next = readUiPrefsFromStateFile(statePath)
      if (last && samePrefs(last, next)) return
      last = next
      bus.publish("ui-prefs", next)
    } catch (err) {
      logDaemonError("ui-prefs-watcher", err)
    }
  }
  const stop = startFileWatchTrigger({
    filePath: statePath,
    matchBasenames: [stateFile],
    debounceMs,
    onTrigger: publishIfChanged,
    onError: (err) => logDaemonError("ui-prefs-watcher", err),
  })
  publishIfChanged()
  return stop
}
