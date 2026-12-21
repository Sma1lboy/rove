import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"

export type KeymapOverrideEntry = { id: string; keys: string[] }

export type ExtractedKeybindingOverrides = {
  entries: KeymapOverrideEntry[]
  prefixEntries: KeymapOverrideEntry[]
  warnings: string[]
}

const MOD_ALIASES: Readonly<Record<string, "ctrl" | "cmd" | "alt" | "shift">> = {
  ctrl: "ctrl",
  control: "ctrl",
  ctl: "ctrl",
  cmd: "cmd",
  command: "cmd",
  meta: "cmd",
  super: "cmd",
  win: "cmd",
  alt: "alt",
  option: "alt",
  opt: "alt",
  shift: "shift",
}

const KEY_ALIASES: Readonly<Record<string, string>> = {
  esc: "escape",
  spacebar: "space",
  pgup: "pageup",
  pgdn: "pagedown",
  pgdown: "pagedown",
}

const KNOWN_NAMED_KEYS = new Set([
  "up",
  "down",
  "left",
  "right",
  "pageup",
  "pagedown",
  "home",
  "end",
  "insert",
  "delete",
  "backspace",
  "tab",
  "space",
  "escape",
  "enter",
  "return",
  ...Array.from({ length: 12 }, (_, i) => `f${i + 1}`),
])

const MOD_ORDER: ReadonlyArray<"ctrl" | "cmd" | "alt" | "shift"> = ["ctrl", "cmd", "alt", "shift"]

export type ChordResult = { chord: string; warning?: string } | { error: string }

export function normalizeChord(raw: string): ChordResult {
  const rawTrimmed = raw.trim()
  const upperLetterKey = rawTrimmed.length === 1 && rawTrimmed >= "A" && rawTrimmed <= "Z"
  const trimmed = raw.trim().toLowerCase()
  if (!trimmed) return { error: "empty chord" }

  const parts = trimmed.split("+")
  let key = parts.pop() ?? ""
  if (key === "" && parts.length > 0 && parts[parts.length - 1] === "") {
    key = "+"
    parts.pop()
  }
  if (!key) return { error: `"${raw}": no key after the modifiers` }

  const mods = new Set<"ctrl" | "cmd" | "alt" | "shift">()
  for (const part of parts) {
    const mod = MOD_ALIASES[part]
    if (!mod) return { error: `"${raw}": unknown modifier "${part}" (use ctrl / cmd / alt / shift)` }
    mods.add(mod)
  }

  key = KEY_ALIASES[key] ?? key
  if (upperLetterKey) mods.add("shift")

  if (mods.has("shift") && mods.size > 1 && key.length === 1) {
    return {
      error: `"${raw}": shift with other modifiers on a single character can never match — legacy terminals send the same byte with and without shift`,
    }
  }

  const prefix = MOD_ORDER.filter((m) => mods.has(m)).join("+")
  const chord = prefix ? `${prefix}+${key}` : key

  if (key.length > 1 && !KNOWN_NAMED_KEYS.has(key)) {
    return { chord, warning: `"${raw}": unrecognized key name "${key}" — the chord may never fire` }
  }
  return { chord }
}

export function platformSectionNames(platform: string): string[] {
  if (platform === "darwin") return ["darwin", "macos", "mac"]
  if (platform === "win32") return ["win32", "windows"]
  return [platform]
}

function extractBindingsMap(section: unknown): Record<string, unknown> | null {
  if (!isObject(section)) return null
  const nested = section.bindings
  if (isObject(nested)) return nested
  return section
}

export function extractKeybindingOverrides(doc: unknown, platform: string): ExtractedKeybindingOverrides {
  const warnings: string[] = []
  if (doc === null || doc === undefined) return { entries: [], prefixEntries: [], warnings }
  if (!isObject(doc)) {
    return {
      entries: [],
      prefixEntries: [],
      warnings: ["config root must be a YAML mapping (e.g. a top-level `bindings:` key)"],
    }
  }

  const merged = new Map<string, string[]>()
  const prefixMerged = new Map<string, string[]>()

  const layers: Array<Record<string, unknown>> = []
  if (doc.bindings !== undefined) {
    if (isObject(doc.bindings)) layers.push(doc.bindings)
    else warnings.push("`bindings:` must be a mapping of id → chord(s)")
  }
  for (const name of platformSectionNames(platform)) {
    const section = doc[name]
    if (section === undefined) continue
    const map = extractBindingsMap(section)
    if (map) layers.push(map)
    else warnings.push(`\`${name}:\` must be a mapping (or contain a \`bindings:\` mapping)`)
  }

  for (const layer of layers) {
    for (const [id, value] of Object.entries(layer)) {
      const modeValues =
        isObject(value) && ("direct" in value || "prefix" in value)
          ? ([
              [merged, value.direct],
              [prefixMerged, value.prefix],
            ] as const)
          : ([[merged, value]] as const)
      for (const [target, modeValue] of modeValues) {
        if (modeValue === undefined) continue
        if (modeValue === null || modeValue === false || (Array.isArray(modeValue) && modeValue.length === 0)) {
          target.set(id, [])
          continue
        }
        const rawChords = typeof modeValue === "string" ? [modeValue] : Array.isArray(modeValue) ? modeValue : null
        if (!rawChords) {
          warnings.push(`${id}: expected a chord string, a list of chords, or null — got ${typeof modeValue}`)
          continue
        }
        const chords: string[] = []
        let anyError = false
        for (const rawChord of rawChords) {
          if (typeof rawChord !== "string") {
            warnings.push(`${id}: chord entries must be strings`)
            anyError = true
            continue
          }
          const result = normalizeChord(rawChord)
          if ("error" in result) {
            warnings.push(`${id}: ${result.error}`)
            anyError = true
            continue
          }
          if (result.warning) warnings.push(`${id}: ${result.warning}`)
          if (!chords.includes(result.chord)) chords.push(result.chord)
        }
        if (chords.length === 0 && anyError) {
          warnings.push(`${id}: no valid chords — keeping the default`)
          continue
        }
        target.set(id, chords)
      }
    }
  }

  return {
    entries: Array.from(merged, ([id, keys]) => ({ id, keys })),
    prefixEntries: Array.from(prefixMerged, ([id, keys]) => ({ id, keys })),
    warnings,
  }
}
