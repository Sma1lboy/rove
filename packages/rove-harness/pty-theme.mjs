import { existsSync, readFileSync, readdirSync, statSync, watch } from "node:fs"
import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"

const BUNDLED_DIR = resolve(import.meta.dirname, "../rove-core/src/theme")
const BUNDLED_NAMES = ["claude", "skylight", "tokyonight", "conductor", "flexoki"]
const DEFAULT_THEME = "claude"
const VALID_MODES = new Set(["dark", "light", "auto"])

export const DEFAULT_DARK_XTERM_THEME = Object.freeze({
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
})

export const DEFAULT_LIGHT_XTERM_THEME = Object.freeze({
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
})

let cachedBundled = null

function readJsonFile(path) {
  try {
    const raw = JSON.parse(readFileSync(path, "utf8"))
    return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : null
  } catch {
    return null
  }
}

function bundledThemes() {
  if (cachedBundled) return cachedBundled
  const out = {}
  for (const name of BUNDLED_NAMES) {
    const parsed = readJsonFile(join(BUNDLED_DIR, `${name}.json`))
    if (parsed && parsed.theme && typeof parsed.theme === "object") out[name] = parsed
  }
  cachedBundled = out
  return out
}

function mergeExtendedTheme(raw, resolveBase) {
  if (!raw || typeof raw !== "object" || !raw.theme || typeof raw.theme !== "object") return null
  if (typeof raw.extends !== "string" || !raw.extends) return raw
  const base = resolveBase(raw.extends)
  if (!base) return raw
  return {
    ...base,
    ...raw,
    defs: { ...(base.defs ?? {}), ...(raw.defs ?? {}) },
    theme: { ...(base.theme ?? {}), ...(raw.theme ?? {}) },
  }
}

function loadUserThemes(themesDir, baseMap) {
  const plain = {}
  const merged = { ...baseMap }
  let entries
  try {
    entries = readdirSync(themesDir).sort()
  } catch {
    return merged
  }
  for (const entry of entries) {
    if (!entry.endsWith(".json")) continue
    const name = entry.slice(0, -".json".length)
    const parsed = readJsonFile(join(themesDir, entry))
    if (parsed && parsed.theme && typeof parsed.theme === "object") {
      plain[name] = parsed
      merged[name] = parsed
    }
  }
  for (const entry of entries) {
    if (entry.startsWith(".")) continue
    const full = join(themesDir, entry)
    let isDir = false
    try {
      isDir = statSync(full).isDirectory()
    } catch {
      continue
    }
    if (!isDir) continue
    const parsed = readJsonFile(join(full, "theme.json"))
    const resolved = mergeExtendedTheme(parsed, (name) => plain[name] ?? baseMap[name])
    if (resolved) merged[entry] = resolved
  }
  return merged
}

function normalizeHex(value) {
  const match = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.exec(value)
  if (!match) return null
  const digits = match[1]
  if (digits.length === 3) {
    const [r, g, b] = digits
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase()
  }
  return `#${digits.slice(0, 6)}`.toLowerCase()
}

function parseRgbHex(value) {
  const match = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*[\d.]+\s*)?\)$/i.exec(value.trim())
  if (!match) return null
  const channels = [Number(match[1]), Number(match[2]), Number(match[3])]
  if (channels.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null
  return `#${channels.map((n) => n.toString(16).padStart(2, "0")).join("")}`
}

export function resolveSlotHex(themeJson, slot, mode = "dark") {
  const defs = themeJson?.defs ?? {}
  const slots = themeJson?.theme ?? {}
  const resolveValue = (value, chain) => {
    if (typeof value === "string") {
      if (value === "transparent" || value === "none") return null
      if (value.startsWith("#")) return normalizeHex(value)
      const rgb = parseRgbHex(value)
      if (rgb) return rgb
      if (chain.includes(value)) return null
      const next = defs[value] ?? slots[value]
      return next === undefined ? null : resolveValue(next, [...chain, value])
    }
    if (value && typeof value === "object") {
      const variant = value[mode]
      return typeof variant === "string" ? resolveValue(variant, chain) : null
    }
    return null
  }
  const initial = slots[slot]
  return initial === undefined ? null : resolveValue(initial, [slot])
}

export function themeToXterm(themeJson, mode = "dark") {
  const fallback = mode === "light" ? DEFAULT_LIGHT_XTERM_THEME : DEFAULT_DARK_XTERM_THEME
  const slot = (name) => resolveSlotHex(themeJson, name, mode)
  const background = slot("background") ?? fallback.background
  const foreground = slot("text") ?? fallback.foreground
  const red = slot("terminalRed") ?? slot("error") ?? fallback.red
  const green = slot("terminalGreen") ?? slot("success") ?? fallback.green
  const yellow = slot("terminalYellow") ?? slot("warning") ?? fallback.yellow
  const blue = slot("terminalBlue") ?? slot("info") ?? fallback.blue
  const magenta = slot("terminalMagenta") ?? slot("syntaxType") ?? fallback.magenta
  const cyan = slot("terminalCyan") ?? slot("secondary") ?? fallback.cyan
  const white = slot("terminalWhite") ?? slot("textMuted") ?? fallback.white
  return {
    background,
    foreground,
    cursor: slot("cursor") ?? slot("primary") ?? fallback.cursor,
    cursorAccent: background,
    selectionBackground: slot("backgroundMenu") ?? slot("backgroundElement") ?? fallback.selectionBackground,
    black: slot("terminalBlack") ?? (mode === "light" ? foreground : background),
    red,
    green,
    yellow,
    blue,
    magenta,
    cyan,
    white,
    brightBlack: slot("terminalBrightBlack") ?? slot("diffLineNumber") ?? slot("textMuted") ?? fallback.brightBlack,
    brightRed: slot("terminalBrightRed") ?? red,
    brightGreen: slot("terminalBrightGreen") ?? green,
    brightYellow: slot("terminalBrightYellow") ?? yellow,
    brightBlue: slot("terminalBrightBlue") ?? blue,
    brightMagenta: slot("terminalBrightMagenta") ?? magenta,
    brightCyan: slot("terminalBrightCyan") ?? slot("accentHover") ?? cyan,
    brightWhite: slot("terminalBrightWhite") ?? (mode === "light" ? background : foreground),
  }
}

export function resolveHarnessHome(env = process.env) {
  const configured = env.ROVE_HOME_DIR?.trim()
  return configured || homedir()
}

export function harnessStatePath(env = process.env) {
  return join(resolveHarnessHome(env), ".config", "rove", "state.json")
}

export function readHarnessTheme(env = process.env) {
  const home = resolveHarnessHome(env)
  const state = readJsonFile(harnessStatePath(env)) ?? {}
  const themes = loadUserThemes(join(home, ".rove", "themes"), bundledThemes())
  const mode = typeof state.themeMode === "string" && VALID_MODES.has(state.themeMode) ? state.themeMode : "dark"
  const pick = (key) => {
    for (const candidate of [state[key], state.activeTheme]) {
      if (typeof candidate === "string" && themes[candidate]) return themes[candidate]
    }
    return themes[DEFAULT_THEME] ?? null
  }
  return {
    mode,
    light: themeToXterm(pick("theme.light"), "light"),
    dark: themeToXterm(pick("theme.dark"), "dark"),
  }
}

export function createHarnessThemeWatcher({ env = process.env, debounceMs = 150 } = {}) {
  const statePath = harnessStatePath(env)
  const themesDir = join(resolveHarnessHome(env), ".rove", "themes")
  const listeners = new Set()
  const watchers = []
  let timer = null
  let current = readHarnessTheme(env)
  let currentJson = JSON.stringify(current)

  const check = () => {
    const next = readHarnessTheme(env)
    const nextJson = JSON.stringify(next)
    if (nextJson === currentJson) return
    current = next
    currentJson = nextJson
    for (const listener of listeners) listener(current, currentJson)
  }

  const schedule = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      check()
    }, debounceMs)
    timer.unref?.()
  }

  const watchDir = (dir) => {
    if (!existsSync(dir)) return
    try {
      const watcher = watch(dir, { persistent: false }, () => schedule())
      watcher.on("error", () => {})
      watchers.push(watcher)
    } catch {
      return
    }
  }

  watchDir(dirname(statePath))
  watchDir(themesDir)

  return {
    read() {
      check()
      return current
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    close() {
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      for (const watcher of watchers) {
        try {
          watcher.close()
        } catch {
          continue
        }
      }
      watchers.length = 0
      listeners.clear()
    },
  }
}
