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

export type HarnessThemeMode = "dark" | "light"
export type HarnessThemeModePreference = HarnessThemeMode | "auto"

export type HarnessThemeSnapshot = {
  mode: HarnessThemeModePreference
  light: HarnessXtermTheme
  dark: HarnessXtermTheme
}

export const DEFAULT_DARK_XTERM_THEME: Readonly<HarnessXtermTheme> = {
  background: "#141413",
  foreground: "#eae7df",
  cursor: "#cc785c",
  cursorAccent: "#141413",
  selectionBackground: "#33312e",
  black: "#141413",
  red: "#ec6f74",
  green: "#9aca86",
  yellow: "#e8c96b",
  blue: "#61aaf2",
  magenta: "#9b87f5",
  cyan: "#d4967e",
  white: "#a9a39a",
  brightBlack: "#6b665f",
  brightRed: "#ec6f74",
  brightGreen: "#9aca86",
  brightYellow: "#e8c96b",
  brightBlue: "#61aaf2",
  brightMagenta: "#9b87f5",
  brightCyan: "#e0ab96",
  brightWhite: "#eae7df",
}

export const DEFAULT_LIGHT_XTERM_THEME: Readonly<HarnessXtermTheme> = {
  background: "#faf9f5",
  foreground: "#1a1917",
  cursor: "#b5532f",
  cursorAccent: "#faf9f5",
  selectionBackground: "#e2ded4",
  black: "#1a1917",
  red: "#ad2f36",
  green: "#2e7c4c",
  yellow: "#8a6220",
  blue: "#1b6cc0",
  magenta: "#7b5bb6",
  cyan: "#b85f3d",
  white: "#5e5953",
  brightBlack: "#8d877d",
  brightRed: "#ad2f36",
  brightGreen: "#2e7c4c",
  brightYellow: "#8a6220",
  brightBlue: "#1b6cc0",
  brightMagenta: "#7b5bb6",
  brightCyan: "#b85f3d",
  brightWhite: "#faf9f5",
}

export const DEFAULT_HARNESS_THEME_SNAPSHOT: HarnessThemeSnapshot = {
  mode: "dark",
  light: { ...DEFAULT_LIGHT_XTERM_THEME },
  dark: { ...DEFAULT_DARK_XTERM_THEME },
}

const XTERM_THEME_KEYS: readonly (keyof HarnessXtermTheme)[] = [
  "background",
  "foreground",
  "cursor",
  "cursorAccent",
  "selectionBackground",
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
  "brightBlack",
  "brightRed",
  "brightGreen",
  "brightYellow",
  "brightBlue",
  "brightMagenta",
  "brightCyan",
  "brightWhite",
]

function parseXtermTheme(
  raw: unknown,
  fallback: Readonly<HarnessXtermTheme>,
): HarnessXtermTheme | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const record = raw as Record<string, unknown>
  if (typeof record.background !== "string" || !record.background) return null
  const out = { ...fallback }
  for (const key of XTERM_THEME_KEYS) {
    const value = record[key]
    if (typeof value === "string" && value.length > 0) out[key] = value
  }
  return out
}

export function parseHarnessThemeSnapshot(
  raw: unknown,
): HarnessThemeSnapshot | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const record = raw as Record<string, unknown>
  const mode = record.mode
  if (mode !== "dark" && mode !== "light" && mode !== "auto") return null
  const light = parseXtermTheme(record.light, DEFAULT_LIGHT_XTERM_THEME)
  const dark = parseXtermTheme(record.dark, DEFAULT_DARK_XTERM_THEME)
  if (!light || !dark) return null
  return { mode, light, dark }
}

export function resolveEffectiveHarnessTheme(
  snapshot: HarnessThemeSnapshot,
  prefersDark: boolean,
  opts: { transparent: boolean; hostBackground?: string },
): {
  effectiveMode: HarnessThemeMode
  pageBackground: string
  xtermTheme: HarnessXtermTheme
} {
  const effectiveMode: HarnessThemeMode =
    snapshot.mode === "auto"
      ? prefersDark
        ? "dark"
        : "light"
      : snapshot.mode
  const base = snapshot[effectiveMode]
  const pageBackground = opts.hostBackground ?? base.background
  const xtermTheme = opts.transparent
    ? {
        ...base,
        background: opts.hostBackground ?? "rgba(0,0,0,0.01)",
      }
    : base
  return { effectiveMode, pageBackground, xtermTheme }
}

export function colorSchemeReply(mode: HarnessThemeMode): string {
  return mode === "light" ? "\x1b[?997;2n" : "\x1b[?997;1n"
}

export type CsiParserHost = {
  parser: {
    registerCsiHandler(
      id: { prefix?: string; intermediates?: string; final: string },
      callback: (params: (number | number[])[]) => boolean | Promise<boolean>,
    ): { dispose(): void }
  }
}

export function wireColorSchemeProtocol(
  term: CsiParserHost,
  getMode: () => HarnessThemeMode,
  send: (data: string) => void,
): {
  notifyModeChange: (mode: HarnessThemeMode) => void
  dispose: () => void
} {
  let notificationsEnabled = false
  const disposables = [
    term.parser.registerCsiHandler(
      { prefix: "?", intermediates: "$", final: "p" },
      (params) => {
        if (params.length !== 1 || params[0] !== 2031) return false
        send(`\x1b[?2031;${notificationsEnabled ? 1 : 2}$y`)
        return true
      },
    ),
    term.parser.registerCsiHandler({ prefix: "?", final: "h" }, (params) => {
      if (!params.includes(2031)) return false
      notificationsEnabled = true
      return params.length === 1
    }),
    term.parser.registerCsiHandler({ prefix: "?", final: "l" }, (params) => {
      if (!params.includes(2031)) return false
      notificationsEnabled = false
      return params.length === 1
    }),
    term.parser.registerCsiHandler({ prefix: "?", final: "n" }, (params) => {
      if (params.length !== 1 || params[0] !== 996) return false
      send(colorSchemeReply(getMode()))
      return true
    }),
  ]
  return {
    notifyModeChange(mode) {
      if (notificationsEnabled) send(colorSchemeReply(mode))
    },
    dispose() {
      for (const d of disposables) d.dispose()
    },
  }
}
