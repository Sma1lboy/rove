import { readFileSync } from "node:fs"
import { kvStatePath } from "../env.ts"
import { DEFAULT_LOCALE, type LocaleId, isLocaleId } from "../i18n/catalog"
import {
  DEFAULT_THEME_MODE,
  FOCUS_ACCENT_SLOTS,
  type FocusAccentSlot,
  THEME_MODE_PREFERENCES,
  type ThemeModePreference,
  hasBundledTheme,
} from "../theme/theme-data"

export const LOCALE_KEY = "locale"

export function defaultTransparentBackground(platform: NodeJS.Platform = process.platform): boolean {
  return platform !== "win32"
}

export interface PersistedUiPrefs {
  readonly theme: string
  readonly themeMode: ThemeModePreference
  readonly transparent: boolean
  readonly focusAccent: FocusAccentSlot | null
  readonly locale: LocaleId
}

export function readPersistedUiPrefs(
  fallbackTheme: string,
  isKnownTheme: (name: string) => boolean = hasBundledTheme,
): PersistedUiPrefs {
  try {
    const parsed = JSON.parse(readFileSync(kvStatePath(), "utf8")) as Record<string, unknown>
    const theme =
      typeof parsed.activeTheme === "string" && isKnownTheme(parsed.activeTheme) ? parsed.activeTheme : fallbackTheme
    const themeMode = (THEME_MODE_PREFERENCES as readonly unknown[]).includes(parsed.themeMode)
      ? (parsed.themeMode as ThemeModePreference)
      : DEFAULT_THEME_MODE
    const transparent =
      typeof parsed.transparentBackground === "boolean" ? parsed.transparentBackground : defaultTransparentBackground()
    const focusAccent =
      typeof parsed.focusAccent === "string" && (FOCUS_ACCENT_SLOTS as readonly string[]).includes(parsed.focusAccent)
        ? (parsed.focusAccent as FocusAccentSlot)
        : null
    const locale = isLocaleId(parsed[LOCALE_KEY]) ? parsed[LOCALE_KEY] : DEFAULT_LOCALE
    return { theme, themeMode, transparent, focusAccent, locale }
  } catch {
    return {
      theme: fallbackTheme,
      themeMode: DEFAULT_THEME_MODE,
      transparent: defaultTransparentBackground(),
      focusAccent: null,
      locale: DEFAULT_LOCALE,
    }
  }
}
