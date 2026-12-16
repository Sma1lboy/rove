import {
  type PartialTerminalScheme,
  cleanFontFamily,
  emptyPartialScheme,
  parseSchemeColor,
} from "./terminal-parser-primitives"

export { type AlacrittyParseResult, parseAlacrittyToml } from "./terminal-alacritty"

function stripLuaComments(text: string): string {
  let out = ""
  let i = 0
  while (i < text.length) {
    const ch = text[i] as string
    if (ch === '"' || ch === "'") {
      const q = ch
      out += ch
      i += 1
      while (i < text.length) {
        const c = text[i] as string
        out += c
        if (c === "\\" && i + 1 < text.length) {
          out += text[i + 1] as string
          i += 2
          continue
        }
        i += 1
        if (c === q) break
      }
      continue
    }
    if (ch === "-" && text[i + 1] === "-") {
      const longOpen = /^\[(=*)\[/.exec(text.slice(i + 2))
      if (longOpen) {
        const closeToken = `]${longOpen[1]}]`
        const closeIdx = text.indexOf(closeToken, i + 2 + longOpen[0].length)
        if (closeIdx < 0) break
        out += "\n"
        i = closeIdx + closeToken.length
        continue
      }
      const nl = text.indexOf("\n", i + 2)
      if (nl < 0) break
      out += "\n"
      i = nl + 1
      continue
    }
    out += ch
    i += 1
  }
  return out
}

function extractBalancedBraces(text: string, openBraceIdx: number): string | null {
  if (text[openBraceIdx] !== "{") return null
  let depth = 0
  let quote: '"' | "'" | null = null
  let escaped = false
  for (let i = openBraceIdx; i < text.length; i += 1) {
    const ch = text[i] as string
    if (quote) {
      if (ch === "\\" && !escaped) {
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
    if (ch === "{") depth += 1
    else if (ch === "}") {
      depth -= 1
      if (depth === 0) return text.slice(openBraceIdx + 1, i)
    }
  }
  return null
}

function extractLuaStrings(snippet: string): string[] {
  const out: string[] = []
  const re = /"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'/g
  let m: RegExpExecArray | null
  // biome-ignore lint/suspicious/noAssignInExpressions: standard regex exec loop
  while ((m = re.exec(snippet)) !== null) {
    const raw = (m[1] ?? m[2] ?? "").replace(/\\(["'\\])/g, "$1")
    out.push(raw)
  }
  return out
}

export interface WeztermParseResult {
  readonly scheme: PartialTerminalScheme
  readonly colorScheme?: string
}

export function parseWeztermLua(text: string): WeztermParseResult {
  const clean = stripLuaComments(text)
  const scheme = emptyPartialScheme()

  const schemeMatch = /(?:^|[\s.,{;])color_scheme\s*=\s*(?:"([^"]+)"|'([^']+)')/.exec(clean)
  const colorScheme = (schemeMatch?.[1] ?? schemeMatch?.[2])?.trim() || undefined

  const colorsRe = /(?:^|[\s.,{;])colors\s*=\s*\{/g
  let cm: RegExpExecArray | null
  // biome-ignore lint/suspicious/noAssignInExpressions: standard regex exec loop
  while ((cm = colorsRe.exec(clean)) !== null) {
    const body = extractBalancedBraces(clean, cm.index + cm[0].length - 1)
    if (!body) continue
    const pickHex = (field: string): string | null => {
      const m = new RegExp(`(?:^|[\\s,{;])${field}\\s*=\\s*(?:"([^"]+)"|'([^']+)')`).exec(body)
      const raw = m?.[1] ?? m?.[2]
      return raw ? parseSchemeColor(raw) : null
    }
    const bg = pickHex("background")
    const fg = pickHex("foreground")
    const cursor = pickHex("cursor_bg")
    if (bg) scheme.background = bg
    if (fg) scheme.foreground = fg
    if (cursor) scheme.cursor = cursor

    for (const [key, offset] of [
      ["ansi", 0],
      ["brights", 8],
    ] as const) {
      const listMatch = new RegExp(`(?:^|[\\s,{;])${key}\\s*=\\s*\\{`).exec(body)
      if (!listMatch) continue
      const arrBody = extractBalancedBraces(body, listMatch.index + listMatch[0].length - 1)
      if (!arrBody) continue
      extractLuaStrings(arrBody)
        .slice(0, 8)
        .forEach((raw, idx) => {
          const hex = parseSchemeColor(raw)
          if (hex) scheme.ansi[offset + idx] = hex
        })
    }
  }

  for (const [field, target] of [
    ["background", "background"],
    ["foreground", "foreground"],
    ["cursor_bg", "cursor"],
  ] as const) {
    const m = new RegExp(`colors\\.${field}\\s*=\\s*(?:"([^"]+)"|'([^']+)')`).exec(clean)
    const raw = m?.[1] ?? m?.[2]
    const hex = raw ? parseSchemeColor(raw) : null
    if (hex) scheme[target] = hex
  }

  const fallbackMatch = /font_with_fallback\s*\(?\s*\{/.exec(clean)
  if (fallbackMatch) {
    const body = extractBalancedBraces(clean, fallbackMatch.index + fallbackMatch[0].length - 1)
    if (body) {
      const trimmed = body.trimStart()
      let candidate: string | undefined
      if (trimmed.startsWith("{")) {
        const firstObj = extractBalancedBraces(trimmed, 0)
        const fam = firstObj ? /family\s*=\s*(?:"([^"]+)"|'([^']+)')/.exec(firstObj) : null
        candidate = fam?.[1] ?? fam?.[2]
      } else {
        candidate = extractLuaStrings(trimmed)[0]
      }
      const cleaned = candidate ? cleanFontFamily(candidate) : undefined
      if (cleaned) scheme.fontFamily = cleaned
    }
  }

  if (!scheme.fontFamily) {
    const fontStr = /\bfont\s*\(\s*(?:"([^"]+)"|'([^']+)')/.exec(clean)
    const raw = fontStr?.[1] ?? fontStr?.[2]
    const cleaned = raw ? cleanFontFamily(raw) : undefined
    if (cleaned) scheme.fontFamily = cleaned
  }

  if (!scheme.fontFamily) {
    const fontTbl = /\bfont\s*\(?\s*\{/.exec(clean)
    if (fontTbl) {
      const body = extractBalancedBraces(clean, fontTbl.index + fontTbl[0].length - 1)
      const fam = body ? /family\s*=\s*(?:"([^"]+)"|'([^']+)')/.exec(body) : null
      const raw = fam?.[1] ?? fam?.[2]
      const cleaned = raw ? cleanFontFamily(raw) : undefined
      if (cleaned) scheme.fontFamily = cleaned
    }
  }

  return { scheme, colorScheme }
}
