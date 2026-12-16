import { readFileSync } from "node:fs"
import { kvStatePath } from "../../env.ts"
import { DEFAULT_LOCALE, type LocaleId, isLocaleId } from "../../i18n/locales"
import {
  DEFAULT_THEME_MODE,
  FOCUS_ACCENT_SLOTS,
  type FocusAccentSlot,
  THEME_MODE_PREFERENCES,
  type ThemeModePreference,
  hasBundledTheme,
  themePick,
} from "../../theme/theme-data"

export const LOCALE_KEY = "locale"

export function defaultTransparentBackground(platform: NodeJS.Platform = process.platform): boolean {
  return platform !== "win32"
}

export interface PersistedUiPrefs {
  readonly themeLight: string
  readonly themeDark: string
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
    const known = (name: string) => (isKnownTheme(name) ? name : fallbackTheme)
    const themeLight = known(themePick(parsed, "light"))
    const themeDark = known(themePick(parsed, "dark"))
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
    return { themeLight, themeDark, themeMode, transparent, focusAccent, locale }
  } catch {
    return {
      themeLight: fallbackTheme,
      themeDark: fallbackTheme,
      themeMode: DEFAULT_THEME_MODE,
      transparent: defaultTransparentBackground(),
      focusAccent: null,
      locale: DEFAULT_LOCALE,
    }
  }
}
