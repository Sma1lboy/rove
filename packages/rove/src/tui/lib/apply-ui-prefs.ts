import { THEME_MODES, THEME_PICK_KEYS, type ThemeMode, themePick } from "@sma1lboy/rove-core/theme/theme-data.ts"

export const UI_PREFS_FOCUS_ACCENT_SLOTS = ["primary", "success", "info"] as const
export type UiPrefsFocusAccentSlot = (typeof UI_PREFS_FOCUS_ACCENT_SLOTS)[number]

export const DEFAULT_FOCUS_ACCENT_SLOT: UiPrefsFocusAccentSlot = "primary"

const UI_PREFS_THEME_MODES = ["dark", "light", "auto"] as const
export type UiPrefsThemeMode = (typeof UI_PREFS_THEME_MODES)[number]
export const DEFAULT_UI_PREFS_THEME_MODE: UiPrefsThemeMode = "dark"

export interface UiPrefsSnapshot {
  readonly theme?: unknown
  readonly themeLight?: unknown
  readonly themeDark?: unknown
  readonly themeMode?: unknown
  readonly transparentBackground?: unknown
  readonly focusAccent?: unknown
}

export interface UiPrefsTarget {
  selectedTheme(mode: ThemeMode): string
  hasTheme(name: string): boolean
  setTheme(mode: ThemeMode, name: string): boolean
  reloadUserThemes(): void
  themeMode(): string
  setThemeMode(mode: UiPrefsThemeMode): void
  transparentBackground(): boolean
  setTransparentBackground(v: boolean): void
  focusAccent(): string
  setFocusAccent(slot: UiPrefsFocusAccentSlot): void
}

export function applyUiPrefs(target: UiPrefsTarget, prefs: UiPrefsSnapshot): void {
  const stored = {
    activeTheme: prefs.theme,
    [THEME_PICK_KEYS.light]: prefs.themeLight,
    [THEME_PICK_KEYS.dark]: prefs.themeDark,
  }
  for (const mode of THEME_MODES) {
    const name = themePick(stored, mode)
    if (name === target.selectedTheme(mode)) continue
    if (!target.hasTheme(name)) target.reloadUserThemes()
    if (target.hasTheme(name)) target.setTheme(mode, name)
  }

  if (prefs.themeMode === null || typeof prefs.themeMode === "string") {
    const mode = normalizeThemeMode(prefs.themeMode)
    if (mode && mode !== target.themeMode()) target.setThemeMode(mode)
  }

  if (
    typeof prefs.transparentBackground === "boolean" &&
    prefs.transparentBackground !== target.transparentBackground()
  ) {
    target.setTransparentBackground(prefs.transparentBackground)
  }

  if (prefs.focusAccent === null || typeof prefs.focusAccent === "string") {
    const slot = normalizeFocusAccent(prefs.focusAccent)
    if (slot && slot !== target.focusAccent()) target.setFocusAccent(slot)
  }
}

export function normalizeFocusAccent(value: string | null): UiPrefsFocusAccentSlot | null {
  if (value === null) return DEFAULT_FOCUS_ACCENT_SLOT
  return (UI_PREFS_FOCUS_ACCENT_SLOTS as readonly string[]).includes(value) ? (value as UiPrefsFocusAccentSlot) : null
}

function normalizeThemeMode(value: string | null): UiPrefsThemeMode | null {
  if (value === null) return DEFAULT_UI_PREFS_THEME_MODE
  return (UI_PREFS_THEME_MODES as readonly string[]).includes(value) ? (value as UiPrefsThemeMode) : null
}
