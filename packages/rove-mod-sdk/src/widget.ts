/**
 * An iPhone widget a mod declares under `[[widgets]]`: typed fields its command prints, and one layout per size
 * built from these pieces. Plain JSON with no expressions, scripts, links or markup. A layout or an output that
 * breaks a rule is refused whole with the reason; only long text is cut, because it is the person's own.
 */

export const WIDGET_FIELD_TYPES = ["number", "text", "list", "date"] as const
export type WidgetFieldType = (typeof WIDGET_FIELD_TYPES)[number]

/**
 * Where a field may be drawn. `lock`: Home Screen, and the Lock Screen once the person turns that on.
 * `home`: Home Screen. `ask`: Home Screen, only after the person allows this field by name.
 */
export const WIDGET_VISIBILITIES = ["lock", "home", "ask"] as const
export type WidgetVisibility = (typeof WIDGET_VISIBILITIES)[number]

export interface WidgetField {
  readonly name: string
  readonly type: WidgetFieldType
  readonly visibility: WidgetVisibility
  /** What the permission switch calls it; the name when absent. */
  readonly label?: string
}

/** Semantic colour; the phone picks the shade for light, dark and tinted screens. */
export const WIDGET_TONES = ["accent", "muted", "success", "warning", "error"] as const
export type WidgetTone = (typeof WIDGET_TONES)[number]

export const WIDGET_TEXT_SIZES = ["small", "body", "title", "large"] as const
export type WidgetTextSize = (typeof WIDGET_TEXT_SIZES)[number]

export const WIDGET_SYMBOLS = [
  "check",
  "star",
  "heart",
  "bell",
  "calendar",
  "clock",
  "drop",
  "leaf",
  "flame",
  "run",
  "book",
  "cart",
  "gift",
] as const
export type WidgetSymbolName = (typeof WIDGET_SYMBOLS)[number]

interface WidgetStyled {
  readonly size?: WidgetTextSize
  readonly tone?: WidgetTone
}

export interface WidgetStack {
  readonly type: "stack"
  /** Default `column`. */
  readonly direction?: "row" | "column"
  readonly gap?: 0 | 1 | 2 | 3
  /** Across the direction; default `start` in a column, `center` in a row. */
  readonly align?: "start" | "center" | "end"
  readonly children: readonly WidgetNode[]
}

export interface WidgetText extends WidgetStyled {
  readonly type: "text"
  /** Fixed words. A text has either this or `value`. */
  readonly text?: string
  /** A `text` field. */
  readonly value?: string
  readonly bold?: boolean
}

export interface WidgetMetric extends WidgetStyled {
  readonly type: "metric"
  /** A `number` field. */
  readonly value: string
  readonly unit?: string
}

export interface WidgetSymbol extends WidgetStyled {
  readonly type: "symbol"
  readonly name: WidgetSymbolName
}

export interface WidgetDate extends WidgetStyled {
  readonly type: "date"
  /** A `date` field. */
  readonly value: string
  /** `days` is the number of calendar days left, counted by the phone, so it moves at midnight without a sync. */
  readonly style?: "relative" | "date" | "time" | "days"
  /** Words after the number; `days` only. */
  readonly unit?: string
}

export interface WidgetList {
  readonly type: "list"
  /** A `list` field. */
  readonly value: string
  readonly max?: 1 | 2 | 3
}

export interface WidgetProgress {
  readonly type: "progress"
  /** A `number` field. */
  readonly value: string
  /** A `number` field, or a fixed number. Zero draws an empty track. */
  readonly max: string | number
  readonly shape?: "bar" | "ring"
  readonly tone?: WidgetTone
  /** A `number` field drawn inside the ring; `ring` only. */
  readonly label?: string
  readonly unit?: string
}

export type WidgetNode =
  | WidgetStack
  | { readonly type: "spacer" }
  | { readonly type: "divider" }
  | WidgetText
  | WidgetMetric
  | WidgetSymbol
  | WidgetDate
  | WidgetList
  | WidgetProgress

/** Home Screen small and medium, Lock Screen rectangle. */
export const WIDGET_SIZES = ["small", "medium", "lock"] as const
export type WidgetSize = (typeof WIDGET_SIZES)[number]

export type WidgetLayouts = { readonly [S in WidgetSize]?: WidgetNode }

export interface WidgetLayoutFile extends WidgetLayouts {
  /** Layouts used instead while the `when` field is 0, "" or an empty list. */
  readonly empty?: WidgetLayouts & { readonly when: string }
}

/** A date is epoch milliseconds. */
export type WidgetValue = number | string | readonly string[]
export type WidgetValues = Readonly<Record<string, WidgetValue>>

export const WIDGET_SCHEMA = 1
export const WIDGET_MAX_FIELDS = 12
export const WIDGET_MAX_NODES = 24
export const WIDGET_MAX_DEPTH = 4
export const WIDGET_MAX_LIST = 3
export const WIDGET_MAX_TEXT = 48
/** The Lock Screen rectangle fits three lines, and Rove keeps the last one for the sync time. */
export const WIDGET_MAX_LOCK_LINES = 2
export const WIDGET_MAX_OUTPUT_BYTES = 4096
export const WIDGET_FIELD_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,31}$/

export type WidgetResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string }

class Refused extends Error {}

function attempt<T>(run: () => T): WidgetResult<T> {
  try {
    return { ok: true, value: run() }
  } catch (err) {
    if (err instanceof Refused) return { ok: false, error: err.message }
    throw err
  }
}

function record(raw: unknown, path: string): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Refused(`${path}: must be an object`)
  return raw as Record<string, unknown>
}

function onlyProps(el: Record<string, unknown>, allowed: readonly string[], path: string): void {
  for (const prop of Object.keys(el)) {
    if (!allowed.includes(prop)) throw new Refused(`${path}: unknown key "${prop}" (use ${allowed.join(", ")})`)
  }
}

function pick<const T extends string | number>(v: unknown, allowed: readonly T[], path: string): T | undefined {
  if (v === undefined) return undefined
  if (!(allowed as readonly unknown[]).includes(v)) throw new Refused(`${path}: must be one of ${allowed.join(", ")}`)
  return v as T
}

function words(v: unknown, path: string): string {
  if (typeof v !== "string" || !v || [...v].length > WIDGET_MAX_TEXT)
    throw new Refused(`${path}: must be 1-${WIDGET_MAX_TEXT} characters`)
  return v
}

interface LayoutState {
  nodes: number
  readonly size: WidgetSize
  readonly fields: ReadonlyMap<string, WidgetField>
}

function fieldRef(state: LayoutState, v: unknown, type: WidgetFieldType, path: string): string {
  const field = typeof v === "string" ? state.fields.get(v) : undefined
  if (!field) throw new Refused(`${path}: ${JSON.stringify(v)} is not a declared field`)
  if (field.type !== type) throw new Refused(`${path}: needs a ${type} field, \`${field.name}\` is ${field.type}`)
  if (state.size === "lock" && field.visibility !== "lock")
    throw new Refused(`${path}: \`${field.name}\` needs visibility = "lock" to be on the Lock Screen`)
  return field.name
}

const PROPS: Record<WidgetNode["type"], readonly string[]> = {
  stack: ["type", "direction", "gap", "align", "children"],
  spacer: ["type"],
  divider: ["type"],
  text: ["type", "text", "value", "size", "tone", "bold"],
  metric: ["type", "value", "unit", "size", "tone"],
  symbol: ["type", "name", "size", "tone"],
  date: ["type", "value", "style", "unit", "size", "tone"],
  list: ["type", "value", "max"],
  progress: ["type", "value", "max", "shape", "tone", "label", "unit"],
}

/** Drop the undefined ones, so a validated layout is plain JSON with only what was written. */
function defined<T extends object>(node: T): T {
  return Object.fromEntries(Object.entries(node).filter(([, v]) => v !== undefined)) as T
}

function readNode(state: LayoutState, raw: unknown, path: string, depth: number): WidgetNode {
  if (depth > WIDGET_MAX_DEPTH) throw new Refused(`${path}: nested deeper than ${WIDGET_MAX_DEPTH}`)
  if (++state.nodes > WIDGET_MAX_NODES) throw new Refused(`${state.size}: more than ${WIDGET_MAX_NODES} pieces`)
  const el = record(raw, path)
  const type = el.type as WidgetNode["type"]
  if (typeof type !== "string" || !Object.hasOwn(PROPS, type))
    throw new Refused(`${path}: unknown piece ${JSON.stringify(el.type)} (use ${Object.keys(PROPS).join(", ")})`)
  onlyProps(el, PROPS[type], path)
  const size = pick(el.size, WIDGET_TEXT_SIZES, `${path}.size`)
  const tone = pick(el.tone, WIDGET_TONES, `${path}.tone`)
  const unit = el.unit === undefined ? undefined : words(el.unit, `${path}.unit`)
  switch (type) {
    case "spacer":
    case "divider":
      return { type }
    case "stack": {
      if (!Array.isArray(el.children) || el.children.length === 0)
        throw new Refused(`${path}: a stack needs at least one child`)
      return defined<WidgetStack>({
        type,
        direction: pick(el.direction, ["row", "column"], `${path}.direction`),
        gap: pick(el.gap, [0, 1, 2, 3], `${path}.gap`),
        align: pick(el.align, ["start", "center", "end"], `${path}.align`),
        children: el.children.map((child, i) => readNode(state, child, `${path}.children[${i}]`, depth + 1)),
      })
    }
    case "text": {
      if ((el.text === undefined) === (el.value === undefined))
        throw new Refused(`${path}: a text has either \`text\` or \`value\``)
      if (el.bold !== undefined && typeof el.bold !== "boolean")
        throw new Refused(`${path}.bold: must be true or false`)
      return defined<WidgetText>({
        type,
        text: el.text === undefined ? undefined : words(el.text, `${path}.text`),
        value: el.value === undefined ? undefined : fieldRef(state, el.value, "text", `${path}.value`),
        size,
        tone,
        bold: el.bold || undefined,
      })
    }
    case "metric":
      return defined<WidgetMetric>({
        type,
        value: fieldRef(state, el.value, "number", `${path}.value`),
        unit,
        size,
        tone,
      })
    case "symbol": {
      const name = pick(el.name, WIDGET_SYMBOLS, `${path}.name`)
      if (!name) throw new Refused(`${path}: a symbol needs a \`name\``)
      return defined<WidgetSymbol>({ type, name, size, tone })
    }
    case "date": {
      const style = pick(el.style, ["relative", "date", "time", "days"], `${path}.style`)
      if (unit !== undefined && style !== "days") throw new Refused(`${path}.unit: only with style "days"`)
      return defined<WidgetDate>({
        type,
        value: fieldRef(state, el.value, "date", `${path}.value`),
        style,
        unit,
        size,
        tone,
      })
    }
    case "list":
      return defined<WidgetList>({
        type,
        value: fieldRef(state, el.value, "list", `${path}.value`),
        max: pick(el.max, [1, 2, 3], `${path}.max`),
      })
    case "progress": {
      const shape = pick(el.shape, ["bar", "ring"], `${path}.shape`)
      if ((el.label !== undefined || unit !== undefined) && shape !== "ring")
        throw new Refused(`${path}: \`label\` and \`unit\` are drawn inside a ring`)
      if (state.size === "lock" && shape === "ring") throw new Refused(`${path}: the Lock Screen draws bars, not rings`)
      if (typeof el.max === "number" && !(Number.isFinite(el.max) && el.max > 0))
        throw new Refused(`${path}.max: must be more than 0`)
      return defined<WidgetProgress>({
        type,
        value: fieldRef(state, el.value, "number", `${path}.value`),
        max: typeof el.max === "number" ? el.max : fieldRef(state, el.max, "number", `${path}.max`),
        shape,
        tone,
        label: el.label === undefined ? undefined : fieldRef(state, el.label, "number", `${path}.label`),
        unit,
      })
    }
  }
}

function lines(node: WidgetNode): number {
  if (node.type !== "stack") return node.type === "spacer" ? 0 : 1
  const each = node.children.map(lines)
  return node.direction === "row" ? Math.max(...each) : each.reduce((a, b) => a + b, 0)
}

function drawsSomething(node: WidgetNode | null): boolean {
  if (!node || node.type === "spacer" || node.type === "divider") return false
  return node.type === "stack" ? node.children.some(drawsSomething) : true
}

function fieldsOf(node: WidgetNode): string[] {
  switch (node.type) {
    case "stack":
      return node.children.flatMap(fieldsOf)
    case "text":
      return node.value === undefined ? [] : [node.value]
    case "metric":
    case "date":
    case "list":
      return [node.value]
    case "progress":
      return [node.value, node.max, node.label].filter((f): f is string => typeof f === "string")
    default:
      return []
  }
}

/**
 * The layout without the pieces that read a field outside `allowed`, or null when nothing is left. A stack that
 * loses all its children goes too, and a divider is kept only between two pieces.
 */
export function pruneWidgetLayout(node: WidgetNode, allowed: ReadonlySet<string>): WidgetNode | null {
  if (node.type === "stack") {
    const kept = node.children.flatMap((child) => pruneWidgetLayout(child, allowed) ?? [])
    const children = kept.filter(
      (child, i) =>
        child.type !== "divider" ||
        (kept.slice(0, i).some(drawsSomething) &&
          kept.slice(i + 1).some(drawsSomething) &&
          kept[i - 1]?.type !== "divider"),
    )
    return children.some(drawsSomething) ? { ...node, children } : null
  }
  return fieldsOf(node).every((name) => allowed.has(name)) ? node : null
}

function readLayouts(
  raw: Record<string, unknown>,
  fields: ReadonlyMap<string, WidgetField>,
  path: string,
): WidgetLayouts {
  const out: { -readonly [S in WidgetSize]?: WidgetNode } = {}
  const free = new Set([...fields.values()].filter((f) => f.visibility !== "ask").map((f) => f.name))
  for (const size of WIDGET_SIZES) {
    if (raw[size] === undefined) continue
    const at = `${path}${size}`
    const node = readNode({ nodes: 0, size, fields }, raw[size], at, 1)
    if (!drawsSomething(pruneWidgetLayout(node, free)))
      throw new Refused(
        `${at}: nothing is left while the fields with visibility = "ask" are off; add a piece without one`,
      )
    if (size === "lock" && lines(node) > WIDGET_MAX_LOCK_LINES)
      throw new Refused(`${at}: the Lock Screen fits ${WIDGET_MAX_LOCK_LINES} lines`)
    out[size] = node
  }
  return out
}

/** Check a layout file against the fields its widget declares. */
export function validateWidgetLayout(raw: unknown, fields: readonly WidgetField[]): WidgetResult<WidgetLayoutFile> {
  return attempt(() => {
    const byName = new Map(fields.map((f) => [f.name, f]))
    const el = record(raw, "layout")
    onlyProps(el, [...WIDGET_SIZES, "empty"], "layout")
    const layouts = readLayouts(el, byName, "")
    if (!layouts.small && !layouts.medium) throw new Refused("layout: needs `small` or `medium`")
    if (el.empty === undefined) return layouts
    const empty = record(el.empty, "empty")
    onlyProps(empty, [...WIDGET_SIZES, "when"], "empty")
    const when = typeof empty.when === "string" ? byName.get(empty.when) : undefined
    if (!when || when.type === "date") throw new Refused("empty.when: must name a declared number, text or list field")
    for (const size of WIDGET_SIZES) {
      if (empty[size] !== undefined && !layouts[size]) throw new Refused(`empty.${size}: \`${size}\` has no layout`)
    }
    if (empty.lock !== undefined && when.visibility !== "lock")
      throw new Refused(`empty.lock: \`${when.name}\` needs visibility = "lock" to decide what the Lock Screen shows`)
    return { ...layouts, empty: { when: when.name, ...readLayouts(empty, byName, "empty.") } }
  })
}

function shortText(v: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: a title copied from a file may hold tabs or escapes
  const line = v.replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim()
  const chars = [...line]
  return chars.length > WIDGET_MAX_TEXT ? `${chars.slice(0, WIDGET_MAX_TEXT - 1).join("")}…` : line
}

function readValue(field: WidgetField, raw: unknown): WidgetValue {
  const at = `\`${field.name}\``
  switch (field.type) {
    case "number":
      if (typeof raw !== "number" || !Number.isFinite(raw)) throw new Refused(`${at}: must be a number`)
      return raw
    case "text":
      if (typeof raw !== "string") throw new Refused(`${at}: must be a string`)
      return shortText(raw)
    case "list":
      if (!Array.isArray(raw) || !raw.every((v): v is string => typeof v === "string"))
        throw new Refused(`${at}: must be an array of strings`)
      return raw.map(shortText).filter(Boolean).slice(0, WIDGET_MAX_LIST)
    case "date": {
      // A bare day is that day where the person is, not midnight in London.
      const text = typeof raw === "string" && /^\d{4}-\d\d-\d\d$/.test(raw) ? `${raw}T00:00:00` : raw
      const ms = typeof text === "string" ? Date.parse(text) : Number.NaN
      if (!Number.isFinite(ms)) throw new Refused(`${at}: must be a date such as "2027-05-01" or an ISO time`)
      return ms
    }
  }
}

/** Check what a widget's command printed: exactly the declared fields, each of its type. */
export function readWidgetOutput(stdout: string, fields: readonly WidgetField[]): WidgetResult<WidgetValues> {
  return attempt(() => {
    if (new TextEncoder().encode(stdout).length > WIDGET_MAX_OUTPUT_BYTES)
      throw new Refused(`output: more than ${WIDGET_MAX_OUTPUT_BYTES} bytes`)
    let raw: unknown
    try {
      raw = JSON.parse(stdout)
    } catch {
      throw new Refused("output: is not one JSON object")
    }
    const el = record(raw, "output")
    for (const name of Object.keys(el)) {
      if (!fields.some((f) => f.name === name)) throw new Refused(`output: \`${name}\` is not a declared field`)
    }
    return Object.fromEntries(
      fields.map((field) => {
        if (el[field.name] === undefined) throw new Refused(`output: \`${field.name}\` is missing`)
        return [field.name, readValue(field, el[field.name])]
      }),
    )
  })
}

export interface WidgetFace {
  readonly layouts: WidgetLayouts
  readonly values: WidgetValues
}

/**
 * What one screen may be sent: its layouts and values, holding only the fields in `allowed`. `empty` is settled
 * here, so the reader of a face never learns about a field it was not given.
 */
export function widgetFace(
  file: WidgetLayoutFile,
  values: WidgetValues,
  sizes: readonly WidgetSize[],
  allowed: ReadonlySet<string>,
): WidgetFace {
  const when = file.empty ? values[file.empty.when] : undefined
  const isEmpty = when !== undefined && (when === 0 || when === "" || (Array.isArray(when) && when.length === 0))
  const layouts: { -readonly [S in WidgetSize]?: WidgetNode } = {}
  const used = new Set<string>()
  for (const size of sizes) {
    const layout = (isEmpty && file.empty?.[size]) || file[size]
    const node = layout ? pruneWidgetLayout(layout, allowed) : null
    if (!node) continue
    layouts[size] = node
    for (const name of fieldsOf(node)) used.add(name)
  }
  return { layouts, values: Object.fromEntries(Object.entries(values).filter(([name]) => used.has(name))) }
}
