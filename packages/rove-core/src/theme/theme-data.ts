import { BUNDLED_THEME_JSONS } from "./bundled"

type HexColor = `#${string}`
type RefName = string
type Variant = { dark: HexColor | RefName; light: HexColor | RefName }
export type ColorValue = HexColor | RefName | Variant

export type ThemeJson = {
  $schema?: string
  mode?: ThemeMode
  fontFamily?: string
  defs?: Record<string, HexColor | RefName>
  theme: Record<string, ColorValue>
}

export const BUNDLED_THEMES: Record<string, ThemeJson> = BUNDLED_THEME_JSONS

export const DEFAULT_THEME = "claude"

export function hasBundledTheme(name: string): boolean {
  return Boolean(BUNDLED_THEMES[name])
}

export type ThemeMode = "dark" | "light"

export const THEME_MODES: ReadonlyArray<ThemeMode> = ["dark", "light"]

export function themeSupportsMode(theme: ThemeJson, mode: ThemeMode): boolean {
  return theme.mode === undefined || theme.mode === mode
}

export const THEME_PICK_KEYS: Readonly<Record<ThemeMode, string>> = { light: "theme.light", dark: "theme.dark" }

export function themePick(state: Readonly<Record<string, unknown>>, mode: ThemeMode): string {
  for (const raw of [state[THEME_PICK_KEYS[mode]], state.activeTheme]) {
    if (typeof raw === "string" && raw.length > 0) return raw
  }
  return DEFAULT_THEME
}

export function themePicksFor(name: string, theme: ThemeJson): Record<string, string> {
  return Object.fromEntries(
    THEME_MODES.filter((m) => themeSupportsMode(theme, m)).map((m) => [THEME_PICK_KEYS[m], name]),
  )
}

export type ThemeModePreference = ThemeMode | "auto"
export const THEME_MODE_PREFERENCES: ReadonlyArray<ThemeModePreference> = ["dark", "light", "auto"]
export const DEFAULT_THEME_MODE: ThemeModePreference = "dark"

export function resolveThemeMode(preference: ThemeModePreference, detected: ThemeMode | null): ThemeMode {
  return preference === "auto" ? (detected ?? "dark") : preference
}

export type FocusAccentSlot = "primary" | "success" | "info"
export const FOCUS_ACCENT_SLOTS: ReadonlyArray<FocusAccentSlot> = ["primary", "success", "info"]
