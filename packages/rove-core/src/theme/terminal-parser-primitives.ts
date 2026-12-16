import { normalizeHex } from "./hex"

export interface PartialTerminalScheme {
  background?: string
  foreground?: string
  cursor?: string
  fontFamily?: string
  ansi: Array<string | undefined>
}

export function emptyPartialScheme(): PartialTerminalScheme {
  return { ansi: new Array<string | undefined>(16).fill(undefined) }
}

export function mergePartialSchemes(
  base: PartialTerminalScheme,
  override: PartialTerminalScheme,
): PartialTerminalScheme {
  const ansi = base.ansi.slice(0, 16)
  while (ansi.length < 16) ansi.push(undefined)
  for (let i = 0; i < 16; i += 1) {
    if (override.ansi[i]) ansi[i] = override.ansi[i]
  }
  return {
    background: override.background ?? base.background,
    foreground: override.foreground ?? base.foreground,
    cursor: override.cursor ?? base.cursor,
    fontFamily: override.fontFamily ?? base.fontFamily,
    ansi,
  }
}

export function parseSchemeColor(raw: string): string | null {
  const trimmed = raw.trim().replace(/^["']|["']$/g, "")
  const token = (trimmed.split(/\s+/)[0] ?? "").replace(/^["']|["']$/g, "")
  if (!token) return null
  if (/^0x[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/i.test(token)) {
    return normalizeHex(`#${token.slice(2)}`)
  }
  return normalizeHex(token.startsWith("#") ? token : `#${token}`)
}

export function cleanFontFamily(raw: string): string | undefined {
  let value = raw.trim()
  if (!value) return undefined
  const kittyFamily = /(?:^|\s)family=(?:"([^"]+)"|'([^']+)'|([^\s]+))/.exec(value)
  if (kittyFamily) {
    value = (kittyFamily[1] ?? kittyFamily[2] ?? kittyFamily[3] ?? "").trim()
  } else if ((value.startsWith('"') && value.includes('"', 1)) || (value.startsWith("'") && value.includes("'", 1))) {
    const q = value[0] as string
    value = value.slice(1, value.indexOf(q, 1)).trim()
  } else {
    const comment = value.indexOf("#")
    if (comment >= 0) value = value.slice(0, comment).trim()
    value = value.replace(/^["']|["']$/g, "").trim()
  }
  if (!value || value.toLowerCase() === "auto" || value.toLowerCase() === "none") return undefined
  if (/[\r\n;{}]/.test(value)) return undefined
  return value
}
