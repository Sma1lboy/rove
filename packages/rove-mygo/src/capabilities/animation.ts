import { later } from "../box/flush.ts"
import { type Box, S } from "../box/state.ts"
import { hooks } from "../dom/hooks.ts"

const fade = (el: any) => {
  const v = el.inline?.get("opacity"),
    n = v === undefined ? -1 : Number.parseFloat(v) * (v.endsWith("%") ? 0.01 : 1),
    b = el.bx
  if (!b || (b.op ?? -1) === n) return
  b.op = n
  if (!loops(el, b, n)) S.ops.push(["o", b.id, n])
}

const LOOP_MAX = 64,
  near = (a: number, b: number) => Math.abs(a - b) < 0.003

function loops(el: any, b: Box, v: number): boolean {
  const now = performance.now()
  let l = el.lp
  if (!l || l.b !== b) l = el.lp = { b, t: [], v: [], n: 0, i: 0 }
  if (l.n) {
    for (let k = 1; k <= 4; k++)
      if (near(l.v[(l.i + k) % l.n], v)) {
        l.i = (l.i + k) % l.n
        return true
      }
    l.n = 0
    l.t = []
    l.v = []
  }
  if (l.t.length && now - l.t.at(-1) > 3000) {
    l.t = []
    l.v = []
  }
  l.t.push(now)
  l.v.push(v)
  if (l.t.length > 2 * LOOP_MAX + 1) {
    l.t.shift()
    l.v.shift()
  }
  const m = l.t.length - 1
  // The oldest value counts as no step: a dot begins anywhere in its loop.
  for (let n = 2; 2 * n < m; n++) {
    let same = true
    for (let i = 0; i <= n && same; i++) same = near(l.v[m - i], l.v[m - i - n])
    if (!same) continue
    const T = l.t[m] - l.t[m - n],
      T2 = l.t[m - n] - l.t[m - 2 * n]
    if (Math.abs(T - T2) > 60) continue
    const vals = l.v.slice(m - n, m),
      at = l.t.slice(m - n, m).map((t: number) => +((t - l.t[m - n]) / T).toFixed(4))
    l.n = n
    l.i = 0
    l.v = vals
    l.t = []
    S.ops.push(["lo", b.id, vals, at, Math.round(T)])
    return true
  }
  return false
}

export function install() {
  S.fade = fade
  hooks.fade = (el: any) => {
    fade(el)
    if (S.ops.length) later()
  }
}
