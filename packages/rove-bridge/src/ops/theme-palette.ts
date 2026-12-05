import { resolveThemeSlotHex } from "@sma1lboy/rove-core/theme/hex.ts"
import { paletteInks, rgbToHex, taskHex } from "@sma1lboy/rove-core/theme/palette-hex.ts"
import { TERMINAL_ANSI_SLOTS } from "@sma1lboy/rove-core/theme/terminal-scheme.ts"
import type { ThemeJson } from "@sma1lboy/rove-core/theme/theme-data.ts"

export type ThemeMode = "dark" | "light"

const SLOTS: Readonly<Record<string, string | null>> = {
  text: null,
  background: null,
  textMuted: "text",
  backgroundPanel: "background",
  backgroundElement: "background",
  backgroundMenu: "backgroundElement",
  border: "text",
  borderActive: "border",
  borderSubtle: "border",
  primary: "text",
  secondary: "text",
  accent: "primary",
  error: "text",
  warning: "text",
  success: "text",
  info: "text",
  diffAdded: "success",
  diffRemoved: "error",
  diffLineNumber: "textMuted",
  syntaxType: "info",
  diffAddedBg: "background",
  diffRemovedBg: "background",
  cursor: "primary",
}

const SYNTAX_SLOTS = [
  "syntaxComment",
  "syntaxString",
  "syntaxKeyword",
  "syntaxNumber",
  "syntaxFunction",
  "syntaxOperator",
] as const

const paletteCache = new WeakMap<ThemeJson, Partial<Record<ThemeMode, Record<string, string>>>>()

export function palette(theme: ThemeJson, mode: ThemeMode): Record<string, string> {
  let byMode = paletteCache.get(theme)
  const hit = byMode?.[mode]
  if (hit) return hit
  const out: Record<string, string> = {}
  const slot = (name: string): string => {
    const known = out[name]
    if (known) return known
    const fallback = SLOTS[name]
    const value =
      resolveThemeSlotHex(theme, name, mode) ??
      (fallback ? slot(fallback) : name === "background" ? "#000000" : "#ffffff")
    out[name] = value
    return value
  }
  for (const name of Object.keys(SLOTS)) slot(name)
  for (const syntax of SYNTAX_SLOTS) {
    const value = resolveThemeSlotHex(theme, syntax, mode)
    if (value) out[syntax] = value
  }
  for (const ansiSlot of TERMINAL_ANSI_SLOTS) {
    const value = resolveThemeSlotHex(theme, ansiSlot, mode)
    if (value) out[ansiSlot] = value
  }
  const cb = paletteInks(theme, mode)
  out.diffAddedColorblind = rgbToHex(cb.diffAddedColorblind)
  out.diffAddedBgColorblind = rgbToHex(cb.diffAddedBgColorblind)
  if (!byMode) {
    byMode = {}
    paletteCache.set(theme, byMode)
  }
  byMode[mode] = out
  return out
}

export function taskColors(theme: ThemeJson, mode: ThemeMode, ids: readonly string[]): Record<string, string> {
  const inks = paletteInks(theme, mode)
  return Object.fromEntries(ids.map((id) => [id, taskHex(id, inks)]))
}
