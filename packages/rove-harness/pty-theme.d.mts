export type HarnessXtermTheme = {
  background: string
  foreground: string
  cursor: string
  cursorAccent: string
  selectionBackground: string
  black: string
  red: string
  green: string
  yellow: string
  blue: string
  magenta: string
  cyan: string
  white: string
  brightBlack: string
  brightRed: string
  brightGreen: string
  brightYellow: string
  brightBlue: string
  brightMagenta: string
  brightCyan: string
  brightWhite: string
}

export type HarnessThemeModePreference = "dark" | "light" | "auto"

export type HarnessThemeSnapshot = {
  mode: HarnessThemeModePreference
  light: HarnessXtermTheme
  dark: HarnessXtermTheme
}

export const DEFAULT_DARK_XTERM_THEME: Readonly<HarnessXtermTheme>
export const DEFAULT_LIGHT_XTERM_THEME: Readonly<HarnessXtermTheme>

export function resolveSlotHex(themeJson: unknown, slot: string, mode?: "dark" | "light"): string | null
export function themeToXterm(themeJson: unknown, mode?: "dark" | "light"): HarnessXtermTheme
export function resolveHarnessHome(env?: NodeJS.ProcessEnv): string
export function harnessStatePath(env?: NodeJS.ProcessEnv): string
export function readHarnessTheme(env?: NodeJS.ProcessEnv): HarnessThemeSnapshot
export function createHarnessThemeWatcher(options?: {
  env?: NodeJS.ProcessEnv
  debounceMs?: number
}): {
  read(): HarnessThemeSnapshot
  subscribe(listener: (snapshot: HarnessThemeSnapshot, json: string) => void): () => void
  close(): void
}
