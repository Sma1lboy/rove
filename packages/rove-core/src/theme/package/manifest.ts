/**
 * Strict validator for a theme package's `theme.json`: the palette goes through the plain-theme
 * validator (`../schema.ts`), slot trees through the Mods element-tree validator.
 *
 * Unknown keys and invalid types reject the whole manifest with exact paths and reasons, so every
 * client falls back to the default theme and can show what to fix.
 */

import { type ModNode, validateModTree } from "@sma1lboy/rove-daemon/plugins/mod-tree"
import { isObject } from "../../lib/is-object.ts"
import { validateTheme } from "../schema.ts"
import type { ThemeJson } from "../theme-data.ts"
import { rejectUnknownKeys, typeLabel, validateEngineColors } from "./engine-colors.ts"
import { SLOT_DATA_KINDS, type SlotDataKind } from "./slot-data.ts"
import { SLOT_FIELDS, THEME_SLOTS, type ThemeSlotId } from "./slots.ts"
import {
  THEME_BORDER_STYLES,
  THEME_DENSITIES,
  THEME_FRAMES,
  THEME_SLOT_SURFACES,
  THEME_SLOT_VARIANTS,
  THEME_STATUS_BAR_MODES,
  type ThemeLayout,
  type ThemePackageValidateResult,
  type ThemeSlotSpec,
  type ThemeValidationIssue,
} from "./types.ts"

export * from "./types.ts"

const COMPONENT_PATH_RE = /^components\/[A-Za-z0-9._/-]+\.(?:tsx|ts|jsx|js)$/

/** A file a package may carry: under `components/`, a script extension, no `..` segment. */
export function isComponentPath(path: string): boolean {
  return COMPONENT_PATH_RE.test(path) && !path.split("/").includes("..")
}
const EXPORT_NAME_RE = /^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/

const TOP_KEYS = new Set([
  "$schema",
  "description",
  "author",
  "extends",
  "fontFamily",
  "defs",
  "theme",
  "engineColors",
  "layout",
  "slots",
])
const LAYOUT_KEYS = new Set([
  "frame",
  "paneGap",
  "shellPadding",
  "radius",
  "radiusSm",
  "radiusXs",
  "density",
  "railWidth",
  "panelWidth",
  "borderStyle",
  "statusBar",
])
const SLOT_SET = new Set<string>(THEME_SLOTS)
const SLOT_SPEC_KEYS = new Set([
  "component",
  "export",
  "fields",
  "secondaryFields",
  "tree",
  "hidden",
  "surface",
  "variant",
  "data",
])

function checkIntRange(
  obj: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
  issues: ThemeValidationIssue[],
): number | undefined {
  const raw = obj[key]
  if (raw === undefined) return undefined
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < min || raw > max) {
    issues.push({
      path: `layout.${key}`,
      message: `must be an integer between ${min} and ${max} (got ${JSON.stringify(raw)})`,
    })
    return undefined
  }
  return raw
}

function checkEnum<T extends string>(
  raw: unknown,
  allowed: readonly T[],
  path: string,
  issues: ThemeValidationIssue[],
): T | undefined {
  if (raw === undefined) return undefined
  if (typeof raw !== "string" || !(allowed as readonly string[]).includes(raw)) {
    issues.push({ path, message: `must be one of ${allowed.join(", ")} (got ${JSON.stringify(raw)})` })
    return undefined
  }
  return raw as T
}

function validateLayout(raw: unknown, issues: ThemeValidationIssue[]): ThemeLayout | undefined {
  if (raw === undefined) return undefined
  if (!isObject(raw)) {
    issues.push({ path: "layout", message: `must be an object (got ${typeLabel(raw)})` })
    return undefined
  }
  rejectUnknownKeys(raw, LAYOUT_KEYS, "layout", issues)
  const frame = checkEnum(raw.frame, THEME_FRAMES, "layout.frame", issues)
  const paneGap = checkIntRange(raw, "paneGap", 0, 32, issues)
  const shellPadding = checkIntRange(raw, "shellPadding", 0, 32, issues)
  const radius = checkIntRange(raw, "radius", 0, 24, issues)
  const radiusSm = checkIntRange(raw, "radiusSm", 0, 20, issues)
  const radiusXs = checkIntRange(raw, "radiusXs", 0, 16, issues)
  const density = checkEnum(raw.density, THEME_DENSITIES, "layout.density", issues)
  const railWidth = checkIntRange(raw, "railWidth", 180, 420, issues)
  const panelWidth = checkIntRange(raw, "panelWidth", 280, 900, issues)
  const borderStyle = checkEnum(raw.borderStyle, THEME_BORDER_STYLES, "layout.borderStyle", issues)
  const statusBar = checkEnum(raw.statusBar, THEME_STATUS_BAR_MODES, "layout.statusBar", issues)
  return {
    ...(frame !== undefined ? { frame } : {}),
    ...(paneGap !== undefined ? { paneGap } : {}),
    ...(shellPadding !== undefined ? { shellPadding } : {}),
    ...(radius !== undefined ? { radius } : {}),
    ...(radiusSm !== undefined ? { radiusSm } : {}),
    ...(radiusXs !== undefined ? { radiusXs } : {}),
    ...(density !== undefined ? { density } : {}),
    ...(railWidth !== undefined ? { railWidth } : {}),
    ...(panelWidth !== undefined ? { panelWidth } : {}),
    ...(borderStyle !== undefined ? { borderStyle } : {}),
    ...(statusBar !== undefined ? { statusBar } : {}),
  }
}

function validateFieldList(
  raw: unknown,
  slotId: ThemeSlotId,
  path: string,
  issues: ThemeValidationIssue[],
): readonly string[] | undefined {
  if (raw === undefined) return undefined
  if (!Array.isArray(raw)) {
    issues.push({ path, message: `must be an array of field names (got ${typeLabel(raw)})` })
    return undefined
  }
  const allowed = new Set(SLOT_FIELDS[slotId])
  const out: string[] = []
  const seen = new Set<string>()
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i]
    if (typeof item !== "string") {
      issues.push({ path: `${path}[${i}]`, message: `field name must be a string (got ${typeLabel(item)})` })
      continue
    }
    if (!allowed.has(item)) {
      issues.push({
        path: `${path}[${i}]`,
        message: `unknown field "${item}" for slot "${slotId}" (valid fields: ${SLOT_FIELDS[slotId].join(", ")})`,
      })
      continue
    }
    if (seen.has(item)) {
      issues.push({ path: `${path}[${i}]`, message: `duplicate field "${item}"` })
      continue
    }
    seen.add(item)
    out.push(item)
  }
  return out
}

function validateSlotSpec(
  slotId: ThemeSlotId,
  raw: unknown,
  issues: ThemeValidationIssue[],
): ThemeSlotSpec | undefined {
  const base = `slots.${slotId}`
  if (!isObject(raw)) {
    issues.push({ path: base, message: `must be an object (got ${typeLabel(raw)})` })
    return undefined
  }
  rejectUnknownKeys(raw, SLOT_SPEC_KEYS, base, issues)

  let component: string | undefined
  if (raw.component !== undefined) {
    if (typeof raw.component !== "string") {
      issues.push({
        path: `${base}.component`,
        message: `must be a relative path string (got ${typeLabel(raw.component)})`,
      })
    } else if (!isComponentPath(raw.component)) {
      issues.push({
        path: `${base}.component`,
        message: `must be a relative path under components/ ending in .tsx, .ts, .jsx, or .js without ".." (got "${raw.component}")`,
      })
    } else {
      component = raw.component
    }
  }

  let exportName: string | undefined
  if (raw.export !== undefined) {
    if (component === undefined && raw.component === undefined) {
      issues.push({ path: `${base}.export`, message: `"export" requires "component" to be set` })
    } else if (typeof raw.export !== "string" || !EXPORT_NAME_RE.test(raw.export)) {
      issues.push({ path: `${base}.export`, message: `must be a valid identifier (got ${JSON.stringify(raw.export)})` })
    } else {
      exportName = raw.export
    }
  }

  const fields = validateFieldList(raw.fields, slotId, `${base}.fields`, issues)
  const secondaryFields = validateFieldList(raw.secondaryFields, slotId, `${base}.secondaryFields`, issues)

  let tree: ModNode | undefined
  if (raw.tree !== undefined) {
    const res = validateModTree(raw.tree)
    if (!res.ok) issues.push({ path: `${base}.tree`, message: res.error })
    else tree = res.tree
  }

  let hidden: boolean | undefined
  if (raw.hidden !== undefined) {
    if (typeof raw.hidden !== "boolean") {
      issues.push({ path: `${base}.hidden`, message: `must be a boolean (got ${typeLabel(raw.hidden)})` })
    } else {
      hidden = raw.hidden
    }
  }

  const surface = checkEnum(raw.surface, THEME_SLOT_SURFACES, `${base}.surface`, issues)
  const variant = checkEnum(raw.variant, THEME_SLOT_VARIANTS, `${base}.variant`, issues)

  let data: SlotDataKind[] | undefined
  if (raw.data !== undefined) {
    const known = SLOT_DATA_KINDS as readonly unknown[]
    if (!Array.isArray(raw.data) || raw.data.some((kind) => !known.includes(kind))) {
      issues.push({ path: `${base}.data`, message: `must be an array of ${SLOT_DATA_KINDS.join(", ")}` })
    } else if (raw.component === undefined) {
      issues.push({ path: `${base}.data`, message: `"data" requires "component": only a component reads it` })
    } else {
      data = [...new Set(raw.data as SlotDataKind[])]
    }
  }

  if (raw.component !== undefined && raw.tree !== undefined) {
    issues.push({ path: base, message: `cannot set both "component" and "tree" on the same slot` })
  }
  if (hidden === true && (raw.component !== undefined || raw.tree !== undefined)) {
    issues.push({ path: base, message: `cannot set "hidden: true" together with "component" or "tree"` })
  }

  return {
    ...(component !== undefined ? { component } : {}),
    ...(exportName !== undefined ? { export: exportName } : {}),
    ...(fields !== undefined ? { fields } : {}),
    ...(secondaryFields !== undefined ? { secondaryFields } : {}),
    ...(tree !== undefined ? { tree } : {}),
    ...(hidden !== undefined ? { hidden } : {}),
    ...(surface !== undefined ? { surface } : {}),
    ...(variant !== undefined ? { variant } : {}),
    ...(data !== undefined ? { data } : {}),
  }
}

function optionalText(
  raw: Record<string, unknown>,
  key: string,
  max: number,
  issues: ThemeValidationIssue[],
): string | undefined {
  const value = raw[key]
  if (value === undefined) return undefined
  if (typeof value === "string" && value.length <= max) return value
  issues.push({ path: key, message: `must be a string of at most ${max} characters` })
  return undefined
}

/**
 * Validate a parsed package `theme.json`, returning every error with its exact path. `baseTheme`
 * resolves `extends` (a bundled or plain user theme); a package has one palette, its own or that one.
 */
export function validateThemePackage(
  raw: unknown,
  baseTheme: (name: string) => ThemeJson | undefined = () => undefined,
): ThemePackageValidateResult {
  if (!isObject(raw)) {
    const issue = { path: "", message: `manifest must be a JSON object at the top level (got ${typeLabel(raw)})` }
    return { ok: false, issues: [issue], summary: issue.message }
  }

  const issues: ThemeValidationIssue[] = []
  rejectUnknownKeys(raw, TOP_KEYS, "", issues)
  const description = optionalText(raw, "description", 240, issues)
  const author = optionalText(raw, "author", 80, issues)

  let palette: ThemeJson = { theme: {} }
  if (raw.extends !== undefined) {
    const own = ["defs", "theme", "fontFamily"].filter((key) => raw[key] !== undefined)
    const base = typeof raw.extends === "string" ? baseTheme(raw.extends) : undefined
    if (own.length > 0) {
      issues.push({
        path: "extends",
        message: `cannot be combined with ${own.join(", ")}: a package has one palette, its own or the theme it extends`,
      })
    } else if (!base) {
      issues.push({
        path: "extends",
        message: `no bundled or plain user theme named ${JSON.stringify(raw.extends)}`,
      })
    } else {
      palette = base
    }
  } else {
    const checked = validateTheme(raw)
    if (checked.ok) palette = checked.theme
    else issues.push({ path: "theme", message: checked.reason })
  }

  const engineColors = validateEngineColors(raw.engineColors, palette.defs ?? {}, issues)
  const layout = validateLayout(raw.layout, issues)

  let slots: Partial<Record<ThemeSlotId, ThemeSlotSpec>> | undefined
  if (raw.slots !== undefined) {
    if (!isObject(raw.slots)) {
      issues.push({ path: "slots", message: `must be an object keyed by slot id (got ${typeLabel(raw.slots)})` })
    } else {
      slots = {}
      for (const [slotKey, spec] of Object.entries(raw.slots)) {
        if (!SLOT_SET.has(slotKey)) {
          issues.push({
            path: `slots.${slotKey}`,
            message: `unknown slot "${slotKey}" (valid slots: ${THEME_SLOTS.join(", ")})`,
          })
          continue
        }
        const validated = validateSlotSpec(slotKey as ThemeSlotId, spec, issues)
        if (validated) slots[slotKey as ThemeSlotId] = validated
      }
    }
  }

  if (issues.length > 0) {
    const summary = issues.map((i) => (i.path ? `${i.path}: ${i.message}` : i.message)).join("; ")
    return { ok: false, issues, summary }
  }

  return {
    ok: true,
    manifest: {
      ...(typeof raw.$schema === "string" ? { $schema: raw.$schema } : {}),
      ...(description !== undefined ? { description } : {}),
      ...(author !== undefined ? { author } : {}),
      ...(typeof raw.extends === "string" ? { extends: raw.extends } : {}),
      ...(palette.fontFamily ? { fontFamily: palette.fontFamily } : {}),
      ...(palette.defs ? { defs: palette.defs } : {}),
      theme: palette.theme,
      ...(engineColors !== undefined ? { engineColors } : {}),
      ...(layout !== undefined ? { layout } : {}),
      ...(slots !== undefined ? { slots } : {}),
    },
  }
}
