import {
  type PartialTerminalScheme,
  cleanFontFamily,
  parseAlacrittyToml,
  parseSchemeColor,
  parseWeztermLua,
} from "./terminal-parsers"
import type { ThemeJson } from "./theme-data"

export interface TerminalScheme {
  readonly background: string
  readonly foreground: string
  readonly cursor?: string
  readonly fontFamily?: string
  readonly ansi: ReadonlyArray<string | undefined>
}

const ANSI_NAMES = [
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
] as const

export const TERMINAL_ANSI_SLOTS = ANSI_NAMES.map(
  (name) => `terminal${name[0]!.toUpperCase()}${name.slice(1)}`,
) as readonly string[]

function normalizeKey(raw: string): string {
  return raw
    .trim()
    .replace(/^.*[.*]/, "")
    .replace(/[-_]/g, "")
    .toLowerCase()
}

function splitLine(line: string): [string, string] | null {
  const trimmed = line.trim()
  if (trimmed === "" || trimmed.startsWith("#") || trimmed.startsWith("!") || trimmed.startsWith(";")) return null
  const m = /^([^\s=:]+)\s*(?:[=:]\s*|\s+)(.+)$/.exec(trimmed)
  return m ? [m[1] as string, (m[2] as string).trim()] : null
}

export function finalizeTerminalScheme(partial: PartialTerminalScheme): TerminalScheme | null {
  if (!partial.background || !partial.foreground) return null
  const ansi = partial.ansi.slice(0, 16)
  while (ansi.length < 16) ansi.push(undefined)
  return {
    background: partial.background,
    foreground: partial.foreground,
    ...(partial.cursor ? { cursor: partial.cursor } : {}),
    ...(partial.fontFamily ? { fontFamily: partial.fontFamily } : {}),
    ansi,
  }
}

export function parseTerminalScheme(text: string): TerminalScheme | null {
  if (/^\s*\[colors\b/m.test(text) || /^\s*colors\.primary\./m.test(text)) {
    const toml = finalizeTerminalScheme(parseAlacrittyToml(text).scheme)
    if (toml) return toml
  }
  if (/\bwezterm\b/.test(text) || /\bcolors\s*=\s*\{/.test(text) || /^\s*return\s*\{/m.test(text)) {
    const lua = finalizeTerminalScheme(parseWeztermLua(text).scheme)
    if (lua) return lua
  }

  let background: string | null = null
  let foreground: string | null = null
  let cursor: string | undefined
  let fontFamily: string | undefined
  const ansi: Array<string | undefined> = new Array(16).fill(undefined)
  for (const line of text.split(/\r?\n/)) {
    const pair = splitLine(line)
    if (!pair) continue
    const key = normalizeKey(pair[0])
    const value = pair[1]
    if (key === "palette") {
      const m = /^(\d{1,2})\s*[=:]\s*(\S+)/.exec(value)
      const index = m ? Number(m[1]) : -1
      const hex = m ? parseSchemeColor(m[2] as string) : null
      if (hex && index >= 0 && index < 16) ansi[index] = hex
      continue
    }
    const indexed = /^color(\d{1,2})$/.exec(key)
    if (indexed) {
      const index = Number(indexed[1])
      const hex = parseSchemeColor(value)
      if (hex && index < 16) ansi[index] = hex
      continue
    }
    if (key === "fontfamily") {
      const family = cleanFontFamily(value)
      if (family && !fontFamily) fontFamily = family
      continue
    }
    if (key === "cursor" || key === "cursorcolor" || key === "cursorbg") {
      const hex = parseSchemeColor(value)
      if (hex) cursor = hex
      continue
    }
    if (key !== "background" && key !== "foreground") continue
    const hex = parseSchemeColor(value)
    if (!hex) continue
    if (key === "background") background = hex
    else foreground = hex
  }
  if (!background || !foreground) return null
  return {
    background,
    foreground,
    ...(cursor ? { cursor } : {}),
    ...(fontFamily ? { fontFamily } : {}),
    ansi,
  }
}

export function mix(from: string, to: string, amount: number): string {
  const channel = (hex: string, i: number) => Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)
  let out = "#"
  for (let i = 0; i < 3; i++) {
    const value = Math.round(channel(from, i) + (channel(to, i) - channel(from, i)) * amount)
    out += value.toString(16).padStart(2, "0")
  }
  return out
}

export function themeFromTerminalScheme(scheme: TerminalScheme): ThemeJson {
  const defs: Record<string, string> = { background: scheme.background, foreground: scheme.foreground }
  if (scheme.cursor) defs.cursor = scheme.cursor
  scheme.ansi.forEach((hex, i) => {
    if (hex) defs[ANSI_NAMES[i] as string] = hex
  })
  const bg = scheme.background
  const fg = scheme.foreground
  defs.panel = mix(bg, fg, 0.04)
  defs.element = mix(bg, fg, 0.08)
  defs.menu = mix(bg, fg, 0.12)
  defs.borderSubtle = mix(bg, fg, 0.14)
  defs.border = mix(bg, fg, 0.24)
  defs.borderActive = mix(bg, fg, 0.5)
  defs.muted = mix(fg, bg, 0.35)
  defs.subtle = mix(fg, bg, 0.55)

  const theme: Record<string, string> = {
    text: "foreground",
    textMuted: "muted",
    background: "background",
    backgroundPanel: "panel",
    backgroundElement: "element",
    backgroundMenu: "menu",
    backgroundDialog: "panel",
    border: "border",
    borderActive: "borderActive",
    borderSubtle: "borderSubtle",
    diffContext: "muted",
    diffHunkHeader: "muted",
    markdownText: "foreground",
    markdownBlockQuote: "muted",
    markdownHorizontalRule: "muted",
    markdownCodeBlock: "foreground",
    syntaxComment: "subtle",
    syntaxVariable: "foreground",
    syntaxPunctuation: "foreground",
    selectedListItemText: "background",
  }
  if (defs.cursor) theme.cursor = "cursor"
  const hues: ReadonlyArray<readonly [slot: string, ...names: string[]]> = [
    ["primary", "blue", "brightBlue"],
    ["secondary", "magenta", "brightMagenta"],
    ["accent", "cyan", "brightCyan"],
    ["error", "red", "brightRed"],
    ["warning", "yellow", "brightYellow"],
    ["success", "green", "brightGreen"],
    ["info", "cyan", "brightCyan"],
    ["diffAdded", "green", "brightGreen"],
    ["diffRemoved", "red", "brightRed"],
    ["markdownHeading", "blue", "brightBlue"],
    ["markdownLink", "cyan", "brightCyan"],
    ["markdownLinkText", "blue", "brightBlue"],
    ["markdownCode", "green", "brightGreen"],
    ["markdownEmph", "yellow", "brightYellow"],
    ["markdownStrong", "magenta", "brightMagenta"],
    ["markdownListItem", "cyan", "brightCyan"],
    ["syntaxKeyword", "magenta", "brightMagenta"],
    ["syntaxFunction", "blue", "brightBlue"],
    ["syntaxString", "green", "brightGreen"],
    ["syntaxNumber", "yellow", "brightYellow"],
    ["syntaxType", "cyan", "brightCyan"],
    ["syntaxOperator", "cyan", "brightCyan"],
  ]
  for (const [slot, ...names] of hues) {
    const name = names.find((n) => defs[n])
    if (name) theme[slot] = name
  }
  if (defs.green) defs.addedBg = mix(bg, defs.green, 0.16)
  if (defs.red) defs.removedBg = mix(bg, defs.red, 0.16)
  if (defs.addedBg) theme.diffAddedBg = "addedBg"
  if (defs.removedBg) theme.diffRemovedBg = "removedBg"
  ANSI_NAMES.forEach((name, i) => {
    if (defs[name]) theme[TERMINAL_ANSI_SLOTS[i] as string] = name
  })
  const ref = (name: string) => `scheme.${name}`
  return {
    ...(scheme.fontFamily ? { fontFamily: scheme.fontFamily } : {}),
    defs: Object.fromEntries(Object.entries(defs).map(([name, hex]) => [ref(name), hex])),
    theme: Object.fromEntries(Object.entries(theme).map(([slot, name]) => [slot, ref(name)])),
  } as ThemeJson
}
