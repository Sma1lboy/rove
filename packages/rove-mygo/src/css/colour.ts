import { len } from "./length.ts"

type Rgba = [number, number, number, number]

const NAMED: Record<string, Rgba> = {
  transparent: [0, 0, 0, 0],
  white: [1, 1, 1, 1],
  black: [0, 0, 0, 1],
  red: [1, 0, 0, 1],
  currentcolor: [0, 0, 0, 1],
}

const lin = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4),
  gam = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.max(0, x) ** (1 / 2.4) - 0.055)

const toLab = ([r, g, b]: Rgba) => {
  const R = lin(r),
    G = lin(g),
    B = lin(b)
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B),
    m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B),
    s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

const fromLab = (L: number, a: number, b: number): [number, number, number] => {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3,
    m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3,
    s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    gam(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    gam(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    gam(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ]
}

export const args = (s: string) => {
  const out: string[] = []
  let d = 0,
    cur = ""
  for (const ch of s) {
    if (ch === "(") d++
    if (ch === ")") d--
    if (ch === "," && !d) {
      out.push(cur.trim())
      cur = ""
    } else cur += ch
  }
  out.push(cur.trim())
  return out
}

const colours = new Map<string, Rgba | null>()

export function rgba(v: string | undefined, cur: string): Rgba | null {
  if (!v) return null
  v = v.trim()
  if (/^currentcolor$/i.test(v)) return v === cur ? null : rgba(cur, "")
  const key = /currentcolor/i.test(v) ? `${v}|${cur}` : v,
    hit = colours.get(key)
  if (hit !== undefined) return hit
  let out: Rgba | null = NAMED[v.toLowerCase()] ?? null
  if (v[0] === "#") {
    const h = v.length < 6 ? [...v.slice(1)].map((c) => c + c).join("") : v.slice(1)
    const n = (i: number) => Number.parseInt(h.slice(i, i + 2), 16) / 255
    out = [n(0), n(2), n(4), h.length > 6 ? n(6) : 1]
  } else if (/^rgba?\(/.test(v)) {
    const p = v
      .slice(v.indexOf("(") + 1, -1)
      .split(/[\s,/]+/)
      .filter(Boolean)
      .map((x, i) => (x.endsWith("%") ? +x.slice(0, -1) / 100 : i < 3 ? +x / 255 : +x))
    out = [p[0]!, p[1]!, p[2]!, p[3] ?? 1]
  } else if (/^oklch\(from /.test(v)) {
    const x = v.slice(11, -1),
      parts: string[] = []
    let d = 0,
      s = ""
    for (const ch of `${x} `) {
      if (ch === "(") d++
      if (ch === ")") d--
      if (ch !== " " || d) s += ch
      if (!d && /[ )]/.test(ch) && s) {
        parts.push(s)
        s = ""
      }
    }
    const b = rgba(parts[0], cur)
    if (b) {
      const [L, a, bb] = toLab(b) as [number, number, number],
        C = Math.hypot(a, bb),
        H = (Math.atan2(bb, a) * 180) / Math.PI,
        n = parts
          .slice(1, 4)
          .map(
            (e) =>
              len(e.replace(/\bl\b/g, String(L)).replace(/\bc\b/g, String(C)).replace(/\bh\b/g, String(H)), 16)?.p ?? 0,
          ) as [number, number, number],
        r = (n[2] * Math.PI) / 180
      out = [...fromLab(n[0], n[1] * Math.cos(r), n[1] * Math.sin(r)), b[3]]
    }
  } else if (/^oklch\(/.test(v)) {
    const p = v
        .slice(6, -1)
        .split(/[\s/]+/)
        .filter(Boolean)
        .map((x, i) => (x.endsWith("%") ? (+x.slice(0, -1) / 100) * (i === 1 ? 0.4 : 1) : Number.parseFloat(x))),
      h = (p[2]! * Math.PI) / 180
    out = [...fromLab(p[0]!, p[1]! * Math.cos(h), p[1]! * Math.sin(h)), p[3] ?? 1]
  } else if (/^color-mix\(/.test(v)) {
    const [space, a, b] = args(v.slice(10, -1)) as [string, string, string]
    const part = (x: string): [Rgba | null, number | undefined] => {
      const m = /^(.*?)\s+([\d.]+)%$/.exec(x) ?? /^([\d.]+)%\s+(.*)$/.exec(x)
      return !m
        ? [rgba(x, cur), undefined]
        : /^[\d.]+$/.test(m[1]!)
          ? [rgba(m[2], cur), +m[1]! / 100]
          : [rgba(m[1], cur), +m[2]! / 100]
    }
    const [ca, pa] = part(a),
      [cb, pb] = part(b)
    if (ca && cb) {
      let p = pa ?? (pb === undefined ? 0.5 : 1 - pb)
      const q = pb ?? 1 - p,
        sum = p + q
      p /= sum
      const al = ca[3] * p + cb[3] * (1 - p)
      if (al === 0) out = [0, 0, 0, 0]
      else {
        const w = (ca[3] * p) / al,
          lab = /oklab|oklch|lab/.test(space)
        const x = lab ? toLab(ca) : ca,
          y = lab ? toLab(cb) : cb,
          m = [0, 1, 2].map((i) => x[i]! * w + y[i]! * (1 - w)) as [number, number, number]
        out = [...(lab ? fromLab(...m) : m), al * Math.min(1, sum)]
      }
    }
  }
  if (out?.some(Number.isNaN)) out = null
  colours.set(key, out)
  return out
}

const hx = (x: number) =>
  Math.round(Math.max(0, Math.min(1, x)) * 255)
    .toString(16)
    .padStart(2, "0")

export const colour = (v: string | undefined, cur: string): string | null => {
  const c = rgba(v, cur)
  return c && `#${hx(c[0])}${hx(c[1])}${hx(c[2])}${hx(c[3])}`
}
