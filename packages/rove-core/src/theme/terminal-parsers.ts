import {
  type PartialTerminalScheme,
  cleanFontFamily,
  emptyPartialScheme,
  mergePartialSchemes,
  parseSchemeColor,
} from "./terminal-parser-primitives"

export { type PartialTerminalScheme, cleanFontFamily, emptyPartialScheme, mergePartialSchemes, parseSchemeColor }

export {
  type AlacrittyParseResult,
  type WeztermParseResult,
  parseAlacrittyToml,
  parseWeztermLua,
} from "./terminal-toml-lua"

export interface GhosttyParseResult {
  readonly scheme: PartialTerminalScheme
  readonly configFiles: readonly string[]
  readonly themeSpec?: string
}

export function parseGhosttyConfig(text: string): GhosttyParseResult {
  const scheme = emptyPartialScheme()
  const configFiles: string[] = []
  let themeSpec: string | undefined
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith("#")) continue
    const eq = line.indexOf("=")
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim().toLowerCase()
    const value = line.slice(eq + 1).trim()
    if (key === "config-file") {
      const path = value
        .replace(/^["']|["']$/g, "")
        .replace(/^\?/, "")
        .trim()
      if (path) configFiles.push(path)
      continue
    }
    if (key === "theme") {
      const cleaned = value.replace(/^["']|["']$/g, "").trim()
      if (cleaned) themeSpec = cleaned
      continue
    }
    if (key === "font-family") {
      const family = cleanFontFamily(value)
      if (!value || value === '""' || value === "''") {
        scheme.fontFamily = undefined
      } else if (family && !scheme.fontFamily) {
        scheme.fontFamily = family
      }
      continue
    }
    if (key === "palette") {
      const m = /^(\d{1,2})\s*[=:]\s*(\S+)/.exec(value)
      const idx = m ? Number(m[1]) : -1
      const hex = m ? parseSchemeColor(m[2] as string) : null
      if (hex && idx >= 0 && idx < 16) scheme.ansi[idx] = hex
      continue
    }
    if (key === "background" || key === "foreground" || key === "cursor-color" || key === "cursor") {
      const hex = parseSchemeColor(value)
      if (!hex) continue
      if (key === "background") scheme.background = hex
      else if (key === "foreground") scheme.foreground = hex
      else scheme.cursor = hex
    }
  }
  return { scheme, configFiles, themeSpec }
}

export function ghosttyThemeName(spec: string): { dark?: string; light?: string } {
  if (!spec.includes(":")) return { dark: spec.trim() || undefined }
  let dark: string | undefined
  let light: string | undefined
  for (const part of spec.split(",")) {
    const idx = part.indexOf(":")
    if (idx <= 0) continue
    const mode = part.slice(0, idx).trim().toLowerCase()
    const name = part.slice(idx + 1).trim()
    if (!name) continue
    if (mode === "dark") dark = name
    else if (mode === "light") light = name
  }
  return { dark, light }
}

export interface KittyParseResult {
  readonly scheme: PartialTerminalScheme
  readonly includes: readonly string[]
}

export function parseKittyConfig(text: string): KittyParseResult {
  const scheme = emptyPartialScheme()
  const includes: string[] = []
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith("#")) continue
    const m = /^([^\s]+)\s+(.+)$/.exec(line)
    if (!m) continue
    const key = (m[1] as string).toLowerCase()
    const value = (m[2] as string).trim()
    if (key === "include" || key === "envinclude") {
      if (key === "include") {
        const target = value.replace(/^["']|["']$/g, "").trim()
        if (target) includes.push(target)
      }
      continue
    }
    if (key === "font_family") {
      const family = cleanFontFamily(value)
      if (family) scheme.fontFamily = family
      continue
    }
    const colorIdx = /^color(\d{1,2})$/.exec(key)
    if (colorIdx) {
      const idx = Number(colorIdx[1])
      const hex = parseSchemeColor(value)
      if (hex && idx >= 0 && idx < 16) scheme.ansi[idx] = hex
      continue
    }
    if (key === "background" || key === "foreground" || key === "cursor") {
      const hex = parseSchemeColor(value)
      if (!hex) continue
      if (key === "background") scheme.background = hex
      else if (key === "foreground") scheme.foreground = hex
      else scheme.cursor = hex
    }
  }
  return { scheme, includes }
}
