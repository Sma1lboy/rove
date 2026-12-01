export type ColorLiteral = { r: number; g: number; b: number; a: number }

const RGB_RE = /^rgba?\(([^()]*)\)$/i

export function isRgbLiteral(s: string): boolean {
  return RGB_RE.test(s.trim())
}

function channel(part: string): number | null {
  if (!/^\d{1,3}$/.test(part)) return null
  const n = Number(part)
  return n <= 255 ? n : null
}

function alpha(part: string): number | null {
  if (!/^(?:0|1|0?\.\d+|1\.0+)$/.test(part)) return null
  return Math.round(Number(part) * 255)
}

export function parseRgbLiteral(value: string): ColorLiteral | null {
  const m = RGB_RE.exec(value.trim())
  if (!m) return null
  const parts = (m[1] as string).split(",").map((p) => p.trim())
  if (parts.length !== 3 && parts.length !== 4) return null
  const r = channel(parts[0] as string)
  const g = channel(parts[1] as string)
  const b = channel(parts[2] as string)
  if (r === null || g === null || b === null) return null
  const a = parts.length === 4 ? alpha(parts[3] as string) : 255
  if (a === null) return null
  return { r, g, b, a }
}
