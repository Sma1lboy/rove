import { args } from "../css/colour.ts"
import { len } from "../css/length.ts"
import { S } from "./state.ts"
import { normal } from "./text-style.ts"

const KEYWORD: Record<string, string> = {
  auto: "auto",
  "fit-content": "fit",
  "min-content": "min",
  "max-content": "max",
  none: "none",
  "100%": "100%",
}

export function size(v: string | undefined, fs: number, tall = false): any {
  if (v === undefined) return undefined
  if (KEYWORD[v]) return KEYWORD[v]
  if (/^-?[\d.]+%$/.test(v)) return v
  if (/\dlh/.test(v)) v = lh(v)
  const mixed = v.includes("%"),
    base = tall ? S.sizing?.baseH : S.sizing?.base
  if (mixed && !/(min|max|clamp)\(/.test(v)) {
    const l = len(v, fs)
    if (l && !l.p && l.c >= 0) return `${l.c}%`
  }
  const l = len(v, fs, mixed ? base : undefined)
  if (mixed && base === undefined) {
    mix.on = true
    return undefined
  }
  return l ? l.p : undefined
}

export const mix = { on: false, n: 0, self: false }

const lh = (v: string) => {
  const h = S.sizing?.C.inh,
    l = h?.v["line-height"],
    n = !h
      ? 16
      : l === "normal"
        ? normal(h.fs, h.v["font-family"])
        : l.endsWith("px")
          ? Number.parseFloat(l)
          : +l * h.fs
  return v.replace(/([\d.]+)r?lh/g, (_, x) => `${x * n}px`)
}

function trackSize(v: string, fs: number) {
  const share = /(min|max|clamp)\(/.test(v) && v.includes("%")
  if (share && S.sizing?.own === undefined) mix.self = true
  return len(v, fs, share ? S.sizing?.own : undefined)
}

export function tracks(v: string, fs: number): any[] | undefined {
  const out: any[] = []
  let d = 0,
    cur = ""
  const parts: string[] = []
  for (const ch of `${v} `) {
    if (ch === "(") d++
    if (ch === ")") d--
    if (ch === " " && !d) {
      if (cur) parts.push(cur)
      cur = ""
    } else cur += ch
  }
  for (const p of parts) {
    if (p[0] === "[") continue
    const rep = /^repeat\(\s*([\w-]+)\s*,\s*(.*)\)$/.exec(p)
    if (rep) {
      const t = tracks(rep[2]!, fs)
      if (!t) return
      let n = +rep[1]!
      if (!n) {
        const lo = /minmax\(\s*([^,]+),/.exec(rep[2]!)?.[1] ?? rep[2]!,
          w = S.sizing?.own,
          min = len(lo, fs, w)?.p ?? 0
        if (w === undefined) mix.self = true
        n = w && min ? Math.max(1, Math.floor((w + S.gapNow) / (min + S.gapNow))) : 1
      }
      for (let i = 0; i < n; i++) out.push(...t)
      continue
    }
    const mm = /^minmax\((.*)\)$/.exec(p),
      [lo, hi] = mm ? args(mm[1]!) : [undefined, p]
    const fr = /^([\d.]+)fr$/.exec(hi!)
    if (fr)
      out.push(
        +fr[1]! ? ["fr", +fr[1]!, lo === undefined || lo === "auto" ? "min" : (trackSize(lo, fs)?.p ?? 0)] : ["px", 0],
      )
    else if (/^(auto|fit-content.*|min-content|max-content)$/.test(hi!)) out.push(["fit"])
    else {
      const l = trackSize(hi!, fs)
      if (!l) return
      out.push(l.c ? ["pct", l.c] : ["px", l.p])
    }
  }
  return out.length ? out : undefined
}
