import { isObject } from "../lib/pure/is-object"
import { isRgbLiteral, parseRgbLiteral } from "./color-literal"
import type { ThemeJson } from "./theme-data"

const HEX_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/

function badRgbLiteral(value: string): string | null {
  if (!isRgbLiteral(value) || parseRgbLiteral(value)) return null
  return `\`${value}\` is not a valid rgb()/rgba() literal (channels 0-255, alpha 0-1, comma-separated)`
}

export type ValidateResult = { ok: true; theme: ThemeJson } | { ok: false; reason: string }

export function isHex(s: string): boolean {
  return HEX_RE.test(s)
}

export function validateTheme(value: unknown): ValidateResult {
  if (!isObject(value)) {
    return { ok: false, reason: "theme must be a JSON object at the top level" }
  }
  const obj = value as Record<string, unknown>

  if (!("theme" in obj)) {
    return { ok: false, reason: "missing required key `theme`" }
  }
  const theme = obj.theme
  if (!isObject(theme)) {
    return { ok: false, reason: "`theme` must be an object map" }
  }

  if ("defs" in obj && obj.defs !== undefined) {
    if (!isObject(obj.defs)) {
      return { ok: false, reason: "`defs` must be an object map" }
    }
    for (const [k, v] of Object.entries(obj.defs)) {
      if (typeof v !== "string") {
        return { ok: false, reason: `defs.${k} must be a string (hex like \"#abc\" or a ref name)` }
      }
      const bad = badRgbLiteral(v)
      if (bad) return { ok: false, reason: `defs.${k}: ${bad}` }
    }
  }

  for (const [slot, raw] of Object.entries(theme)) {
    if (typeof raw === "string") {
      const bad = badRgbLiteral(raw)
      if (bad) return { ok: false, reason: `theme.${slot}: ${bad}` }
      continue
    }
    if (!isObject(raw)) {
      return {
        ok: false,
        reason: `theme.${slot} must be a string or a { dark, light } object (got ${raw === null ? "null" : Array.isArray(raw) ? "array" : typeof raw})`,
      }
    }
    const variant = raw as Record<string, unknown>
    if (typeof variant.dark !== "string") {
      return { ok: false, reason: `theme.${slot}.dark must be a string` }
    }
    if (typeof variant.light !== "string") {
      return { ok: false, reason: `theme.${slot}.light must be a string` }
    }
    for (const mode of ["dark", "light"] as const) {
      const bad = badRgbLiteral(variant[mode] as string)
      if (bad) return { ok: false, reason: `theme.${slot}.${mode}: ${bad}` }
    }
  }

  if ("mode" in obj && obj.mode !== undefined && obj.mode !== "dark" && obj.mode !== "light") {
    return { ok: false, reason: '`mode` must be "dark" or "light" when present' }
  }

  if ("$schema" in obj && obj.$schema !== undefined && typeof obj.$schema !== "string") {
    return { ok: false, reason: "`$schema` must be a string when present" }
  }

  if ("fontFamily" in obj && obj.fontFamily !== undefined) {
    if (typeof obj.fontFamily !== "string" || obj.fontFamily.trim().length === 0) {
      return { ok: false, reason: "`fontFamily` must be a non-empty string when present" }
    }
    if (/[\r\n;{}]/.test(obj.fontFamily)) {
      return { ok: false, reason: "`fontFamily` must not contain newlines or CSS delimiter characters" }
    }
  }

  return { ok: true, theme: obj as unknown as ThemeJson }
}
