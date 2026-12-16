import {
  type PartialTerminalScheme,
  cleanFontFamily,
  emptyPartialScheme,
  parseSchemeColor,
} from "./terminal-parser-primitives"

const TOML_COLOR_NAMES = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"] as const

function stripTomlComment(line: string): string {
  let quote: '"' | "'" | null = null
  let escaped = false
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i] as string
    if (quote) {
      if (quote === '"' && ch === "\\" && !escaped) {
        escaped = true
        continue
      }
      if (ch === quote && !escaped) quote = null
      escaped = false
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === "#") return line.slice(0, i)
  }
  return line
}

function unquoteTomlString(raw: string): string | null {
  const s = raw.trim()
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    return s
      .slice(1, -1)
      .replace(/\\(["\\])/g, "$1")
      .replace(/\\t/g, "\t")
      .replace(/\\n/g, "\n")
  }
  if (s.startsWith("'") && s.endsWith("'") && s.length >= 2) {
    return s.slice(1, -1)
  }
  return null
}

function parseTomlStringArray(raw: string): string[] {
  const trimmed = raw.trim()
  if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) return []
  const inner = trimmed.slice(1, -1)
  const items: string[] = []
  let i = 0
  while (i < inner.length) {
    const ch = inner[i] as string
    if (ch === '"' || ch === "'") {
      const start = i
      i += 1
      while (i < inner.length) {
        if (ch === '"' && inner[i] === "\\") {
          i += 2
          continue
        }
        if (inner[i] === ch) {
          i += 1
          break
        }
        i += 1
      }
      const unquoted = unquoteTomlString(inner.slice(start, i))
      if (unquoted !== null) items.push(unquoted)
      continue
    }
    i += 1
  }
  return items
}

function parseTomlInlineTable(raw: string): Array<[string, string]> {
  const trimmed = raw.trim()
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return []
  const inner = trimmed.slice(1, -1)
  const pairs: Array<[string, string]> = []
  let start = 0
  let quote: '"' | "'" | null = null
  let depth = 0
  let escaped = false
  const pushPart = (segment: string) => {
    const eq = segment.indexOf("=")
    if (eq > 0) pairs.push([segment.slice(0, eq).trim(), segment.slice(eq + 1).trim()])
  }
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i] as string
    if (quote) {
      if (quote === '"' && ch === "\\" && !escaped) {
        escaped = true
        continue
      }
      if (ch === quote && !escaped) quote = null
      escaped = false
      continue
    }
    if (ch === '"' || ch === "'") quote = ch
    else if (ch === "{" || ch === "[") depth += 1
    else if (ch === "}" || ch === "]") depth = Math.max(0, depth - 1)
    else if (ch === "," && depth === 0) {
      pushPart(inner.slice(start, i))
      start = i + 1
    }
  }
  pushPart(inner.slice(start))
  return pairs
}

function bracketDelta(text: string): number {
  let quote: '"' | "'" | null = null
  let escaped = false
  let delta = 0
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] as string
    if (quote) {
      if (quote === '"' && ch === "\\" && !escaped) {
        escaped = true
        continue
      }
      if (ch === quote && !escaped) quote = null
      escaped = false
      continue
    }
    if (ch === '"' || ch === "'") quote = ch
    else if (ch === "[" || ch === "{") delta += 1
    else if (ch === "]" || ch === "}") delta -= 1
  }
  return delta
}

interface AlacrittyParseState {
  readonly scheme: PartialTerminalScheme
  readonly imports: string[]
  indexedEntry: { index?: number; color?: string } | null
}

function applyAlacrittyEntry(state: AlacrittyParseState, fullKey: string, rawValue: string): void {
  const k = fullKey.toLowerCase()
  const val = rawValue.trim()

  if (val.startsWith("{") && val.endsWith("}")) {
    for (const [subKey, subVal] of parseTomlInlineTable(val)) {
      const cleanSub = subKey.replace(/^["']|["']$/g, "")
      applyAlacrittyEntry(state, `${k}.${cleanSub}`, subVal)
    }
    return
  }

  if (k === "import" || k === "general.import") {
    for (const item of parseTomlStringArray(val)) {
      if (item.trim()) state.imports.push(item.trim())
    }
    return
  }

  if (k === "colors.ansi" || k === "colors.brights") {
    const offset = k === "colors.brights" ? 8 : 0
    const arr = parseTomlStringArray(val)
    arr.slice(0, 8).forEach((entry, idx) => {
      const hex = parseSchemeColor(entry)
      if (hex) state.scheme.ansi[offset + idx] = hex
    })
    return
  }

  if (k === "colors.indexed_colors.index") {
    const idx = Number.parseInt(val, 10)
    if (state.indexedEntry && Number.isInteger(idx)) state.indexedEntry.index = idx
    return
  }
  if (k === "colors.indexed_colors.color") {
    const str = unquoteTomlString(val)
    const hex = str ? parseSchemeColor(str) : null
    if (state.indexedEntry && hex) state.indexedEntry.color = hex
    return
  }

  const str = unquoteTomlString(val)
  if (str === null) return

  if (k === "font.normal.family" || k === "font.family") {
    const family = cleanFontFamily(str)
    if (family && (k === "font.normal.family" || !state.scheme.fontFamily)) state.scheme.fontFamily = family
    return
  }

  if (k === "colors.primary.background" || k === "colors.background") {
    const hex = parseSchemeColor(str)
    if (hex) state.scheme.background = hex
    return
  }
  if (k === "colors.primary.foreground" || k === "colors.foreground") {
    const hex = parseSchemeColor(str)
    if (hex) state.scheme.foreground = hex
    return
  }
  if (k === "colors.cursor.cursor" || k === "colors.cursor_bg") {
    const hex = parseSchemeColor(str)
    if (hex) state.scheme.cursor = hex
    return
  }
  if (k.startsWith("colors.normal.") || k.startsWith("colors.bright.")) {
    const bright = k.startsWith("colors.bright.")
    const name = k.slice(bright ? "colors.bright.".length : "colors.normal.".length)
    const idx = (TOML_COLOR_NAMES as readonly string[]).indexOf(name)
    const hex = idx >= 0 ? parseSchemeColor(str) : null
    if (hex) state.scheme.ansi[(bright ? 8 : 0) + idx] = hex
  }
}

export interface AlacrittyParseResult {
  readonly scheme: PartialTerminalScheme
  readonly imports: readonly string[]
}

export function parseAlacrittyToml(text: string): AlacrittyParseResult {
  const state: AlacrittyParseState = { scheme: emptyPartialScheme(), imports: [], indexedEntry: null }
  let section = ""

  const flushIndexed = () => {
    if (state.indexedEntry && state.indexedEntry.index !== undefined && state.indexedEntry.color) {
      if (state.indexedEntry.index >= 0 && state.indexedEntry.index < 16) {
        state.scheme.ansi[state.indexedEntry.index] = state.indexedEntry.color
      }
    }
    state.indexedEntry = null
  }

  let pendingKey: string | null = null
  let pendingValue = ""
  let pendingDepth = 0

  for (const rawLine of text.split(/\r?\n/)) {
    const stripped = stripTomlComment(rawLine).trim()
    if (!stripped) continue

    if (pendingKey !== null) {
      pendingValue += ` ${stripped}`
      pendingDepth += bracketDelta(stripped)
      if (pendingDepth <= 0) {
        applyAlacrittyEntry(state, pendingKey, pendingValue)
        pendingKey = null
        pendingValue = ""
        pendingDepth = 0
      }
      continue
    }

    const arrayTable = /^\[\[([^\]]+)\]\]$/.exec(stripped)
    if (arrayTable) {
      flushIndexed()
      section = (arrayTable[1] as string).trim().toLowerCase()
      if (section === "colors.indexed_colors") state.indexedEntry = {}
      continue
    }

    const table = /^\[([^\]]+)\]$/.exec(stripped)
    if (table) {
      flushIndexed()
      section = (table[1] as string).trim().toLowerCase()
      continue
    }

    const eq = stripped.indexOf("=")
    if (eq <= 0) continue
    const keyPart = stripped
      .slice(0, eq)
      .trim()
      .split(".")
      .map((part) => part.trim().replace(/^["']|["']$/g, ""))
      .join(".")
    const valPart = stripped.slice(eq + 1).trim()
    const fullKey = section ? `${section}.${keyPart}` : keyPart
    const depth = bracketDelta(valPart)
    if (depth > 0) {
      pendingKey = fullKey
      pendingValue = valPart
      pendingDepth = depth
      continue
    }
    applyAlacrittyEntry(state, fullKey, valPart)
  }

  flushIndexed()
  return { scheme: state.scheme, imports: state.imports }
}
