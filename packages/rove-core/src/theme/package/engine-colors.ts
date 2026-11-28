/**
 * `engineColors` validation and resolution for theme packages, in the theme colour grammar
 * (hex, `rgb()`/`rgba()`, a `defs` ref, or a `{ dark, light }` pair).
 */

import { isObject } from "../../lib/is-object.ts"
import { isRgbLiteral, parseRgbLiteral } from "../color-literal.ts"
import { isHex } from "../schema.ts"
import type { ColorValue } from "../theme-data.ts"
import type { ThemeValidationIssue } from "./types.ts"

const VARIANT_KEYS = new Set(["dark", "light"])
const ENGINE_KEY_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/i

export function typeLabel(value: unknown): string {
  if (value === null) return "null"
  if (Array.isArray(value)) return "array"
  return typeof value
}

export function rejectUnknownKeys(
  obj: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  prefix: string,
  issues: ThemeValidationIssue[],
): void {
  const valid = [...allowed].join(", ")
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      issues.push({
        path: prefix ? `${prefix}.${key}` : key,
        message: `unknown key "${key}" (allowed: ${valid})`,
      })
    }
  }
}

function validateColorAtom(
  raw: unknown,
  path: string,
  defs: Readonly<Record<string, string>>,
  issues: ThemeValidationIssue[],
): string | undefined {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    issues.push({ path, message: `must be a hex color, rgb()/rgba() literal, or defs ref (got ${typeLabel(raw)})` })
    return undefined
  }
  const value = raw.trim()
  if (isHex(value)) return value
  if (isRgbLiteral(value)) {
    if (parseRgbLiteral(value)) return value
    issues.push({
      path,
      message: `"${value}" is not a valid rgb()/rgba() literal (channels 0-255, alpha 0-1, comma-separated)`,
    })
    return undefined
  }
  if (Object.hasOwn(defs, value)) return value
  const defNames = Object.keys(defs)
  const hint = defNames.length > 0 ? `; defined defs: ${defNames.join(", ")}` : "; no defs declared"
  issues.push({ path, message: `"${value}" is not a valid hex/rgb() color or known defs key${hint}` })
  return undefined
}

function validateColorValue(
  raw: unknown,
  path: string,
  defs: Readonly<Record<string, string>>,
  issues: ThemeValidationIssue[],
): ColorValue | undefined {
  if (typeof raw === "string") return validateColorAtom(raw, path, defs, issues) as ColorValue | undefined
  if (!isObject(raw)) {
    issues.push({ path, message: `must be a color string or { dark, light } object (got ${typeLabel(raw)})` })
    return undefined
  }
  rejectUnknownKeys(raw, VARIANT_KEYS, path, issues)
  const dark = validateColorAtom(raw.dark, `${path}.dark`, defs, issues)
  const light = validateColorAtom(raw.light, `${path}.light`, defs, issues)
  if (!dark || !light) return undefined
  return { dark, light }
}

export function validateEngineColors(
  raw: unknown,
  defs: Readonly<Record<string, string>>,
  issues: ThemeValidationIssue[],
): Record<string, ColorValue> | undefined {
  if (raw === undefined) return undefined
  if (!isObject(raw)) {
    issues.push({ path: "engineColors", message: `must be an object map (got ${typeLabel(raw)})` })
    return undefined
  }
  const out: Record<string, ColorValue> = {}
  for (const [engine, value] of Object.entries(raw)) {
    if (!ENGINE_KEY_RE.test(engine)) {
      issues.push({
        path: `engineColors.${engine}`,
        message: `invalid engine key "${engine}" (use letters, digits, dot, underscore, hyphen)`,
      })
      continue
    }
    const checked = validateColorValue(value, `engineColors.${engine}`, defs, issues)
    if (checked !== undefined) out[engine] = checked
  }
  return out
}

/** Resolve `engineColors` for a mode into engine id -> color string. */
export function resolveEngineColors(
  manifest: {
    readonly defs?: Readonly<Record<string, string>>
    readonly engineColors?: Readonly<Record<string, ColorValue>>
  },
  mode: "dark" | "light",
): Record<string, string> {
  const defs = manifest.defs ?? {}
  const out: Record<string, string> = {}
  for (const [engine, value] of Object.entries(manifest.engineColors ?? {})) {
    let cur = typeof value === "string" ? value : value[mode]
    const seen = new Set<string>()
    while (!isHex(cur) && !isRgbLiteral(cur) && Object.hasOwn(defs, cur) && !seen.has(cur)) {
      seen.add(cur)
      cur = defs[cur] as string
    }
    out[engine] = cur
  }
  return out
}
