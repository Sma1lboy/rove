import { readPersistedUiPrefs } from "@sma1lboy/rove-core/lib/node/persisted-ui-prefs.ts"
import { resolveThemeSlotHex } from "@sma1lboy/rove-core/theme/hex.ts"
import { loadUserThemes } from "@sma1lboy/rove-core/theme/loader.ts"
import { BUNDLED_THEMES, DEFAULT_THEME, type ThemeJson, type ThemeMode } from "@sma1lboy/rove-core/theme/theme-data.ts"
import {
  DEFAULT_TERMINAL_COLORS,
  type TerminalDefaultColors,
  parseTerminalDefaultColors,
} from "@sma1lboy/rove-daemon/daemon/tasks/terminal-colors.ts"

export function terminalDefaultColorsForTheme(theme: ThemeJson, mode: ThemeMode = "dark"): TerminalDefaultColors {
  return (
    parseTerminalDefaultColors({
      foreground: resolveThemeSlotHex(theme, "text", mode),
      background: resolveThemeSlotHex(theme, "background", mode),
    }) ?? DEFAULT_TERMINAL_COLORS
  )
}

export function readPersistedTerminalDefaultColors(): TerminalDefaultColors {
  const themes: Record<string, ThemeJson> = { ...BUNDLED_THEMES }
  for (const { name, theme } of loadUserThemes()) themes[name] = theme
  const prefs = readPersistedUiPrefs(DEFAULT_THEME, (name) => Boolean(themes[name]))
  const mode = prefs.themeMode === "light" ? "light" : "dark"
  const selected = themes[mode === "light" ? prefs.themeLight : prefs.themeDark] ?? themes[DEFAULT_THEME]
  return selected ? terminalDefaultColorsForTheme(selected, mode) : DEFAULT_TERMINAL_COLORS
}
