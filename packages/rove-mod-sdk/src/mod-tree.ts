/**
 * The element tree a mod draws: plain JSON, no callbacks, no markup. The
 * daemon validates every tree a mod sends and both the TUI and the web render
 * the same validated tree with their own primitives, so the vocabulary here is
 * what EVERY host can draw. A tree that breaks a rule is refused whole, never
 * repaired: a host that guessed would draw something the author never wrote.
 */

/** Semantic role; each host's theme picks the colour. Same set as row tokens. */
export const MOD_TONES = ["info", "success", "warning", "error", "muted"] as const
export type ModTone = (typeof MOD_TONES)[number]

/** Spacing step: terminal cells in the TUI, a fixed px scale in the web. */
export type ModSpace = 0 | 1 | 2 | 3

export interface ModBox {
  readonly type: "box"
  readonly direction?: "row" | "column"
  readonly gap?: ModSpace
  readonly padding?: ModSpace
  readonly border?: boolean
  /** Share the parent's free room with its other growing siblings: equal columns in a row. */
  readonly grow?: boolean
  /** A quiet filled surface behind the box: a board's lane. */
  readonly tint?: boolean
  readonly children: readonly ModNode[]
}

export interface ModText {
  readonly type: "text"
  readonly text: string
  readonly tone?: ModTone
  readonly bold?: boolean
  /** Secondary text: one size down in the web, the same cell in the TUI. */
  readonly small?: boolean
  /** A short label drawn as a badge (the web fills it; the TUI keeps the tone). */
  readonly chip?: boolean
}

export interface ModButton {
  readonly type: "button"
  /** Unique in the tree; a press reaches the mod as this key. */
  readonly key: string
  readonly label: string
  readonly tone?: ModTone
}

/** A one-line text field; Enter submits its text to the mod under `key`. */
export interface ModInput {
  readonly type: "input"
  /** Unique in the tree, shared with buttons. */
  readonly key: string
  readonly placeholder?: string
  /** What the field holds when drawn; a redraw with the same value keeps the user's typing. */
  readonly value?: string
}

export interface ModMenuItem {
  readonly key: string
  readonly label: string
  readonly checked?: boolean
  readonly disabled?: boolean
}

export interface ModMenuOther {
  readonly key: string
  readonly label: string
  readonly placeholder?: string
}

export interface ModMenu {
  readonly type: "menu"
  readonly key: string
  readonly label: string
  readonly items: readonly ModMenuItem[]
  readonly other?: ModMenuOther
}

export type ModNode = ModBox | ModText | ModButton | ModInput | ModMenu

export const MOD_TREE_MAX_NODES = 400
export const MOD_TREE_MAX_MENU_ENTRIES = 1024
export const MOD_TREE_MAX_DEPTH = 12
export const MOD_TEXT_MAX = 4000
export const MOD_LABEL_MAX = 40
/** Longest text a client submits from an `input`. */
export const MOD_INPUT_MAX = 4000
export const MOD_KEY_PATTERN = /^[A-Za-z0-9._:-]{1,64}$/
/** A mod's own pane id; the host scopes it by mod id. */
export const MOD_PANE_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/
export const MOD_TITLE_MAX = 60

export type ModTreeResult =
  | { readonly ok: true; readonly tree: ModNode }
  | { readonly ok: false; readonly error: string }

const ALLOWED: Record<ModNode["type"], ReadonlySet<string>> = {
  box: new Set(["type", "direction", "gap", "padding", "border", "grow", "tint", "children"]),
  text: new Set(["type", "text", "tone", "bold", "small", "chip"]),
  button: new Set(["type", "key", "label", "tone"]),
  menu: new Set(["type", "key", "label", "items", "other"]),
  input: new Set(["type", "key", "placeholder", "value"]),
}

function isTone(v: unknown): v is ModTone {
  return typeof v === "string" && (MOD_TONES as readonly string[]).includes(v)
}

function isSpace(v: unknown): v is ModSpace {
  return v === 0 || v === 1 || v === 2 || v === 3
}

class Refused extends Error {}

function readLabel(label: unknown, path: string): string {
  if (typeof label !== "string" || !label.length || label.length > MOD_LABEL_MAX)
    throw new Refused(`${path}: label must be 1-${MOD_LABEL_MAX} chars`)
  return label
}

interface ValidationState {
  nodes: number
  entries: number
  readonly keys: Set<string>
}

function claimKey(state: ValidationState, key: unknown, path: string, type: string): string {
  if (typeof key !== "string" || !MOD_KEY_PATTERN.test(key)) throw new Refused(`${path}: bad ${type} key`)
  if (state.keys.has(key)) throw new Refused(`${path}: duplicate key "${key}"`)
  state.keys.add(key)
  return key
}

function validateBooleanProps(el: Record<string, unknown>, props: readonly string[], path: string): void {
  for (const prop of props) {
    if (el[prop] !== undefined && typeof el[prop] !== "boolean") throw new Refused(`${path}: ${prop} must be boolean`)
  }
}

function validateMenuEntry(state: ValidationState, raw: unknown, path: string, other: true): ModMenuOther
function validateMenuEntry(state: ValidationState, raw: unknown, path: string, other: false): ModMenuItem
function validateMenuEntry(
  state: ValidationState,
  raw: unknown,
  path: string,
  other: boolean,
): ModMenuItem | ModMenuOther {
  if (++state.entries > MOD_TREE_MAX_MENU_ENTRIES)
    throw new Refused(`more than ${MOD_TREE_MAX_MENU_ENTRIES} menu entries`)
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Refused(`${path}: invalid menu entry`)
  const el = raw as Record<string, unknown>
  const allowed = other ? ["key", "label", "placeholder"] : ["key", "label", "checked", "disabled"]
  for (const prop of Object.keys(el)) if (!allowed.includes(prop)) throw new Refused(`${path}: unknown prop "${prop}"`)
  const key = claimKey(state, el.key, path, "menu")
  const label = readLabel(el.label, path)
  if (other) {
    const placeholder = el.placeholder
    if (placeholder !== undefined && (typeof placeholder !== "string" || placeholder.length > MOD_INPUT_MAX))
      throw new Refused(`${path}: invalid placeholder`)
    return { key, label, ...(placeholder !== undefined ? { placeholder } : {}) }
  }
  validateBooleanProps(el, ["checked", "disabled"], path)
  return {
    key,
    label,
    ...(el.checked !== undefined ? { checked: Boolean(el.checked) } : {}),
    ...(el.disabled !== undefined ? { disabled: Boolean(el.disabled) } : {}),
  }
}

function validateTextNode(el: Record<string, unknown>, path: string): ModText {
  if (typeof el.text !== "string" || el.text.length > MOD_TEXT_MAX) {
    throw new Refused(`${path}: text must be a string of at most ${MOD_TEXT_MAX} chars`)
  }
  validateBooleanProps(el, ["bold", "small", "chip"], path)
  return {
    type: "text",
    text: el.text,
    ...(el.tone !== undefined ? { tone: el.tone as ModTone } : {}),
    ...(el.bold ? { bold: true } : {}),
    ...(el.small ? { small: true } : {}),
    ...(el.chip ? { chip: true } : {}),
  }
}

function validateMenuNode(state: ValidationState, el: Record<string, unknown>, path: string): ModMenu {
  const key = claimKey(state, el.key, path, "menu")
  const label = readLabel(el.label, path)
  if (
    !Array.isArray(el.items) ||
    el.items.length > MOD_TREE_MAX_MENU_ENTRIES ||
    (!el.items.length && el.other === undefined)
  )
    throw new Refused(`${path}: invalid menu items`)
  const items = Array.from(el.items, (item, i) => validateMenuEntry(state, item, `${path}.items[${i}]`, false))
  return {
    type: "menu",
    key,
    label,
    items,
    ...(el.other !== undefined ? { other: validateMenuEntry(state, el.other, `${path}.other`, true) } : {}),
  }
}

function validateInputNode(state: ValidationState, el: Record<string, unknown>, path: string): ModInput {
  const key = claimKey(state, el.key, path, "input")
  for (const prop of ["placeholder", "value"] as const) {
    const v = el[prop]
    if (v !== undefined && (typeof v !== "string" || v.length > MOD_INPUT_MAX)) {
      throw new Refused(`${path}: ${prop} must be a string of at most ${MOD_INPUT_MAX} chars`)
    }
  }
  return {
    type: "input",
    key,
    ...(el.placeholder !== undefined ? { placeholder: el.placeholder as string } : {}),
    ...(el.value !== undefined ? { value: el.value as string } : {}),
  }
}

function validateButtonNode(state: ValidationState, el: Record<string, unknown>, path: string): ModButton {
  const key = claimKey(state, el.key, path, "button")
  return {
    type: "button",
    key,
    label: readLabel(el.label, path),
    ...(el.tone !== undefined ? { tone: el.tone as ModTone } : {}),
  }
}

function validateBoxNode(state: ValidationState, el: Record<string, unknown>, path: string, depth: number): ModBox {
  if (el.direction !== undefined && el.direction !== "row" && el.direction !== "column") {
    throw new Refused(`${path}: direction must be "row" or "column"`)
  }
  for (const prop of ["gap", "padding"] as const) {
    if (el[prop] !== undefined && !isSpace(el[prop])) throw new Refused(`${path}: ${prop} must be 0-3`)
  }
  validateBooleanProps(el, ["border", "grow", "tint"], path)
  if (!Array.isArray(el.children)) throw new Refused(`${path}: box needs children`)
  return {
    type: "box",
    ...(el.direction !== undefined ? { direction: el.direction as "row" | "column" } : {}),
    ...(el.gap !== undefined ? { gap: el.gap as ModSpace } : {}),
    ...(el.padding !== undefined ? { padding: el.padding as ModSpace } : {}),
    ...(el.border ? { border: true } : {}),
    ...(el.grow ? { grow: true } : {}),
    ...(el.tint ? { tint: true } : {}),
    children: el.children.map((child, i) => validateNode(state, child, `${path}.children[${i}]`, depth + 1)),
  }
}

function validateNode(state: ValidationState, raw: unknown, path: string, depth: number): ModNode {
  if (depth > MOD_TREE_MAX_DEPTH) throw new Refused(`${path}: deeper than ${MOD_TREE_MAX_DEPTH}`)
  if (++state.nodes > MOD_TREE_MAX_NODES) throw new Refused(`more than ${MOD_TREE_MAX_NODES} elements`)
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Refused(`${path}: not an element`)
  const el = raw as Record<string, unknown>
  const type = el.type
  if (type !== "box" && type !== "text" && type !== "button" && type !== "input" && type !== "menu") {
    throw new Refused(`${path}: unknown element ${JSON.stringify(type)}`)
  }
  for (const prop of Object.keys(el)) {
    if (!ALLOWED[type].has(prop)) throw new Refused(`${path}: ${type} has no prop "${prop}"`)
  }
  if (el.tone !== undefined && !isTone(el.tone))
    throw new Refused(`${path}: tone must be one of ${MOD_TONES.join(", ")}`)
  if (type === "text") return validateTextNode(el, path)
  if (type === "menu") return validateMenuNode(state, el, path)
  if (type === "input") return validateInputNode(state, el, path)
  if (type === "button") return validateButtonNode(state, el, path)
  return validateBoxNode(state, el, path, depth)
}

/** Validate and copy a tree (the copy holds only known props). */
export function validateModTree(input: unknown): ModTreeResult {
  const state: ValidationState = { nodes: 0, entries: 0, keys: new Set<string>() }
  try {
    return { ok: true, tree: validateNode(state, input, "tree", 1) }
  } catch (err) {
    if (err instanceof Refused) return { ok: false, error: err.message }
    throw err
  }
}

/** One open mod pane, as the `mod.ui` channel carries it. */
export interface ModPaneView {
  /** Owning mod id. */
  readonly plugin: string
  /** The owning mod's manifest `name`; clients label the mod's rail row with it. */
  readonly name?: string
  /** The mod's own pane id. */
  readonly id: string
  readonly title: string
  readonly tree: ModNode
}

/** Parse a `mod.ui` payload, re-validating every tree (a client trusts no publisher). */
export function parseModUiPayload(payload: unknown): readonly ModPaneView[] | null {
  const panes = (payload as { panes?: unknown } | undefined)?.panes
  if (!Array.isArray(panes)) return null
  const out: ModPaneView[] = []
  for (const raw of panes) {
    if (!raw || typeof raw !== "object") continue
    const p = raw as Record<string, unknown>
    if (typeof p.plugin !== "string" || typeof p.id !== "string" || typeof p.title !== "string") continue
    const tree = validateModTree(p.tree)
    if (!tree.ok) continue
    out.push({
      plugin: p.plugin,
      ...(typeof p.name === "string" ? { name: p.name } : {}),
      id: p.id,
      title: p.title,
      tree: tree.tree,
    })
  }
  return out
}
