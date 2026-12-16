import {
  WIDGET_FIELD_PATTERN,
  WIDGET_FIELD_TYPES,
  WIDGET_MAX_FIELDS,
  WIDGET_SCHEMA,
  WIDGET_VISIBILITIES,
  type WidgetField,
  type WidgetFieldType,
  type WidgetVisibility,
} from "@sma1lboy/rove-mod-sdk/contract"
import { asCommand, asPlatforms, asString, asStringArray, asTableArray, asTimeoutMs, fail } from "./manifest-coerce.ts"
import { insideMod } from "./manifest-pages.ts"
import type { ModCommandSpec } from "./manifest.ts"

export interface ModWidget extends ModCommandSpec {
  readonly id: string
  readonly title: string
  readonly layout: string
  readonly watch: readonly string[]
  readonly everyMinutes?: number
  readonly maxAgeMinutes: number
  readonly fields: readonly WidgetField[]
}

const DEFAULT_MAX_AGE_MINUTES = 60
const MAX_WATCH = 8
const WIDGET_KEYS = [
  "id",
  "title",
  "schema",
  "command",
  "platforms",
  "timeout_ms",
  "layout",
  "watch",
  "every_minutes",
  "max_age_minutes",
  "fields",
]

function minutes(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max)
    fail(`\`${field}\` must be a whole number of minutes between ${min} and ${max}`)
  return value
}

function onlyKeys(table: Record<string, unknown>, allowed: readonly string[], at: string): void {
  for (const key of Object.keys(table)) if (!allowed.includes(key)) fail(`${at} has no key \`${key}\``)
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (!(allowed as readonly unknown[]).includes(value)) fail(`\`${field}\` must be ${allowed.join(" | ")}`)
  return value as T
}

const askFirst = (type: WidgetFieldType): boolean => type === "text" || type === "list"

function parseFields(raw: unknown, at: string): WidgetField[] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail(`\`${at}\` must be a table of fields`)
  const entries = Object.entries(raw)
  if (entries.length === 0 || entries.length > WIDGET_MAX_FIELDS)
    fail(`\`${at}\` needs 1 to ${WIDGET_MAX_FIELDS} fields`)
  return entries.map(([name, spec]) => {
    const here = `${at}.${name}`
    if (!WIDGET_FIELD_PATTERN.test(name)) fail(`field name \`${name}\` may use letters, digits and underscores`)
    if (!spec || typeof spec !== "object" || Array.isArray(spec)) fail(`\`${here}\` must be a table`)
    const t = spec as Record<string, unknown>
    onlyKeys(t, ["type", "visibility", "label"], here)
    const type = oneOf(t.type, WIDGET_FIELD_TYPES, `${here}.type`)
    const visibility: WidgetVisibility =
      t.visibility === undefined
        ? askFirst(type)
          ? "ask"
          : "home"
        : oneOf(t.visibility, WIDGET_VISIBILITIES, `${here}.visibility`)
    if (visibility === "lock" && askFirst(type))
      fail(`\`${here}\`: a ${type} field cannot be on the Lock Screen; only numbers and dates can`)
    return { name, type, visibility, ...(t.label === undefined ? {} : { label: asString(t.label, `${here}.label`) }) }
  })
}

export function parseModWidgets(raw: unknown, localId: RegExp): ModWidget[] {
  const widgets = asTableArray(raw, "widgets").map((t, i) => {
    const at = `widgets[${i}]`
    onlyKeys(t, WIDGET_KEYS, at)
    const id = asString(t.id, `${at}.id`)
    if (!localId.test(id)) fail(`widget id \`${id}\` may not contain dots`)
    if (t.schema !== undefined && t.schema !== WIDGET_SCHEMA)
      fail(`${at}.schema ${String(t.schema)} needs a newer Rove; this one reads ${WIDGET_SCHEMA}`)
    const layout = asString(t.layout, `${at}.layout`)
    if (!insideMod(layout)) fail(`widget \`${id}\` layout \`${layout}\` must be a path inside the mod`)
    const watch = asStringArray(t.watch, `${at}.watch`) ?? []
    if (watch.length > MAX_WATCH) fail(`\`${at}.watch\` lists more than ${MAX_WATCH} files`)
    return {
      id,
      title: asString(t.title, `${at}.title`),
      command: asCommand(t.command, `${at}.command`),
      platforms: asPlatforms(t.platforms, `${at}.platforms`),
      timeoutMs: asTimeoutMs(t.timeout_ms, `${at}.timeout_ms`),
      layout,
      watch,
      ...(t.every_minutes === undefined
        ? {}
        : { everyMinutes: minutes(t.every_minutes, `${at}.every_minutes`, 5, 1440) }),
      maxAgeMinutes: minutes(t.max_age_minutes ?? DEFAULT_MAX_AGE_MINUTES, `${at}.max_age_minutes`, 5, 10_080),
      fields: parseFields(t.fields, `${at}.fields`),
    }
  })
  const seen = new Set<string>()
  for (const widget of widgets) {
    if (seen.has(widget.id)) fail(`duplicate widget id \`${widget.id}\``)
    seen.add(widget.id)
  }
  return widgets
}
