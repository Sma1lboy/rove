import { args, colour, rgba } from "../css/colour.ts"
import { len } from "../css/length.ts"

export function gradient(v: string, cur: string): any {
  const m = /^linear-gradient\((.*)\)$/.exec(v)
  if (!m) return
  const a = args(m[1]!)
  let angle = 180
  if (/^(to |-?[\d.]+deg|in )/.test(a[0]!)) {
    const h = a.shift()!
    const d = /(-?[\d.]+)deg/.exec(h)
    angle = d ? +d[1]! : /to right/.test(h) ? 90 : /to left/.test(h) ? 270 : /to top/.test(h) ? 0 : 180
  }
  const st = a.map((x) => {
    const p = /^(.*?)(?:\s+([\d.]+)%)?(?:\s+[\d.]+%)?$/.exec(x)!
    return [colour(p[1], cur), p[2] === undefined ? null : +p[2] / 100] as [string, number | null]
  })
  if (st.some((s) => !s[0])) return
  st.forEach((s, i) => {
    if (s[1] === null) s[1] = i / (st.length - 1)
  })

  st.forEach((s, i) => {
    if (s[0].endsWith("00")) s[0] = `${(st[i + 1] ?? st[i - 1])![0].slice(0, 7)}00`
  })
  return { angle, st }
}

export function shadows(v: string, fs: number, cur: string): any[] {
  return args(v).flatMap((one) => {
    const inset = /\binset\b/.test(one)
    one = one.replace(/\binset\b/, "").trim()
    const m = /^((?:-?[\d.]+(?:px|rem|em)?\s+){1,3}-?[\d.]+(?:px|rem|em)?)\s*(.*)$/.exec(one)
    if (!m) return []
    const n = m[1]!.split(/\s+/).map((x) => len(x, fs)?.p ?? 0),
      c = rgba(m[2] || cur, cur)
    return !c || c[3] === 0 ? [] : [[n[0], n[1], n[2] ?? 0, n[3] ?? 0, colour(m[2] || cur, cur), inset ? 1 : 0]]
  })
}
