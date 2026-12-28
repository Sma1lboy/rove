import { window } from "../dom/document.ts"

export interface Len {
  p: number
  c: number
}

const vals = new Map<string, Len | null>()

export let needBase = false

export const clearBase = () => {
  needBase = false
}

export function len(v: string | undefined, fs: number, base?: number): Len | null {
  if (!v) return null
  if (v === "0") return { p: 0, c: 0 }
  const simple = /^(-?[\d.]+)px$/.exec(v)
  if (simple) return { p: +simple[1]!, c: 0 }
  const key = `${v}|${/em|ch|lh/.test(v) ? fs : ""}|${v.includes("%") ? (base ?? "") : ""}|${/v[hw]/.test(v) ? `${window.innerWidth}x${window.innerHeight}` : ""}`
  const hit = vals.get(key)
  if (hit !== undefined) return hit
  let i = 0
  const s = v
  const ws = () => {
    while (s[i] === " ") i++
  }
  const fold = (x: Len): number => {
    if (x.c && base === undefined) {
      needBase = true
      return x.p
    }
    return x.p + (x.c * (base ?? 0)) / 100
  }
  const atom = (): Len => {
    ws()
    if (s[i] === "-" && /[(a-z]/.test(s[i + 1] ?? "")) {
      i++
      const x = atom()
      return { p: -x.p, c: -x.c }
    }
    const fn = /^(calc|min|max|clamp|round)?\(/.exec(s.slice(i))
    if (fn) {
      i += fn[0].length
      const a = [sum()]
      ws()
      while (s[i] === ",") {
        i++
        a.push(sum())
        ws()
      }
      i++
      if (!fn[1] || fn[1] === "calc") return a[0]!
      if (a.every((x) => x.c === 0) || base !== undefined || true) {
        const n = a.map(fold)
        return {
          p:
            fn[1] === "min"
              ? Math.min(...n)
              : fn[1] === "max"
                ? Math.max(...n)
                : fn[1] === "clamp"
                  ? Math.max(n[0]!, Math.min(n[1]!, n[2]!))
                  : n[0]!,
          c: 0,
        }
      }
    }
    const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?)([a-z%]*)/i.exec(s.slice(i))
    if (!m) throw 0
    i += m[0].length
    const n = +m[1]!
    switch (m[2]) {
      case "%":
        return { p: 0, c: n }
      case "rem":
        return { p: n * 16, c: 0 }
      case "em":
        return { p: n * fs, c: 0 }
      case "ch":
        return { p: n * fs * 0.6, c: 0 }
      case "vh":
      case "dvh":
      case "svh":
      case "lvh":
        return { p: (n * window.innerHeight) / 100, c: 0 }
      case "vw":
      case "dvw":
        return { p: (n * window.innerWidth) / 100, c: 0 }
      case "cqw":
      case "cqi":
        return { p: 0, c: n }
      default:
        return { p: n, c: 0 }
    }
  }
  const mul = (): Len => {
    let a = atom()
    for (;;) {
      ws()
      const o = s[i]
      if (o !== "*" && o !== "/") return a
      i++
      const b = atom()
      a =
        o === "/"
          ? { p: a.p / b.p, c: a.c / b.p }
          : a.c
            ? { p: a.p * b.p, c: a.c * b.p }
            : { p: a.p * b.p, c: a.p * b.c }
    }
  }
  const sum = (): Len => {
    let a = mul()
    for (;;) {
      ws()
      const o = s[i]
      if (o !== "+" && o !== "-") return a
      i++
      const b = mul(),
        k = o === "+" ? 1 : -1
      a = { p: a.p + k * b.p, c: a.c + k * b.c }
    }
  }
  let out: Len | null
  const had = needBase
  needBase = false
  try {
    out = sum()
    ws()
    if (i < s.length || !Number.isFinite(out.p)) out = null
  } catch {
    out = null
  }
  if (base !== undefined && out) out = { p: fold(out), c: 0 }
  if (!needBase) vals.set(key, out)
  needBase ||= had
  return out
}
