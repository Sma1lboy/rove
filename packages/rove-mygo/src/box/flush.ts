import { get } from "../css/cascade.ts"
import { len } from "../css/length.ts"
import { asksWidth } from "../css/match.ts"
import { flushStyle, mark, onDirty, onRestyled } from "../css/restyle.ts"
import { goal, span } from "../debug/latency.ts"
import { note } from "../debug/repaint.ts"
import { document, window } from "../dom/document.ts"
import { hooks } from "../dom/hooks.ts"
import { build } from "./build.ts"
import { ask, geo } from "./geometry.ts"
import { drop } from "./ops.ts"
import { S, dirty, needs, selfs, sizes, times } from "./state.ts"
import { hiddenBy, hoist, outOf } from "./tree.ts"
const G = globalThis as any

onRestyled((el, was) => {
  let x: any = el
  if (was && el.C && was.display === el.C.display && x.bx && !/^inline/.test(x.C.display) && x.isConnected) {
    dirty.add(x)
    if (get(was, "position") !== get(el.C, "position")) dirty.add(x.parentElement)
    return
  }
  x = el.parentNode?.nodeType === 1 ? el.parentElement : el
  dirty.add(el)
  while (x.parentElement && (/^(inline|contents|table-row)/.test(x.C?.display ?? "contents") || !x.bx))
    x = x.parentElement
  dirty.add(x)
})

hooks.text = (t) => {
  let x: any = t.parentElement
  if (!x) return
  while (x.parentElement && (/^(inline|contents|table-row)/.test(x.C?.display ?? "contents") || !x.bx))
    x = x.parentElement
  dirty.add(x)
  later()
}

hooks.gone = (c: any) => {
  gone.push(c)
}

const gone: any[] = []

function sweep(c: any) {
  if (c.nodeType !== 1 && !c.pseudo) return
  for (const b of [c.bx, c.inner, ...(c.anon ?? [])]) if (b) drop(b)
  c.bx = c.inner = c.anon = c.C = undefined
  needs.delete(c)
  sizes.delete(c)
  if (c.floats) {
    c.floats.float?.delete(c)
    dirty.add(c.floats)
    c.floats = undefined
  }
  for (const pseudo of [c.pb, c.pa]) if (pseudo) sweep(pseudo)
  c.pb = c.pa = undefined
  for (let k = c.first; k; k = k.next) sweep(k)
}

let queued = false

export const later = () => {
  if (!queued) {
    queued = true
    window.queueMicrotask(() => {
      queued = false
      flush()
    })
  }
}

onDirty(later)

export function prepare() {
  G.__flushStyle()
  const t1 = performance.now()
  for (const c of gone) if (!c.isConnected) sweep(c)
  gone.length = 0
  for (let round = 0; dirty.size && round < 8; round++) {
    const all = [...dirty].filter((e) => e.isConnected && e.C)
    dirty.clear()
    for (const e of all) (e as any).bd = true
    for (const e of all as any[]) {
      if (!e.bd) continue
      if (e === document.documentElement) {
        build(e, "root")
        S.ops.push(["root", e.bx!.id])
        continue
      }
      let up = e.parentElement
      if (hiddenBy(e)) {
        for (let p = up; p; p = p.parentElement)
          if (p.float?.size && [...p.float].some((f: any) => e.contains(f))) dirty.add(p)
        if (e.bx)
          for (; up; up = up.parentElement)
            if (up.bx) {
              dirty.add(up)
              break
            }
        e.bd = false
        continue
      }
      const id = e.bx?.id,
        now =
          /^(contents|table-row.*)$/.test(e.C.display) || (/^inline$/.test(e.C.display) && !e.bx)
            ? 0
            : build(e, outOf(e) ? "float" : (e.pd ?? up?.C?.display ?? "root"))
      if (now !== id || !now || (outOf(e) && !e.floats)) {
        const q = outOf(e) ? (hoist(e), e.floats) : up
        let p = q
        while (p.parentElement && !p.bx) p = p.parentElement
        if (p.bx || p === document.documentElement) dirty.add(p)
      }
    }
  }
  const t2 = performance.now()
  times.box += t2 - t1
  if (t2 - t1 > 0.01) span("box", t1)
}

let styling = false

G.__flushStyle = () => {
  if (styling) return
  styling = true
  try {
    if ((document as any).desc) {
      const t = performance.now()
      flushStyle()
      times.style += performance.now() - t
      span("style", t)
    }
  } finally {
    styling = false
  }
}

export const width = (p: any, w: number) => {
  const g = (k: string) => len(get(p.C, k), p.C.inh.fs)?.p ?? 0,
    n = w - g("padding-left") - g("padding-right")
  if (n !== p.cw) {
    p.cw = n
    mark(p, new Set(["@"]))
  }
}

export const ownWidth = (e: any, w: number) => {
  const g = (k: string) => len(get(e.C, k), e.C.inh.fs)?.p ?? 0,
    n = w - g("padding-left") - g("padding-right")
  if (n > 0 && n !== e.own) {
    e.own = n
    dirty.add(e)
  }
}

export function flush() {
  prepare()
  if (asksWidth.size) {
    const l = [...asksWidth].filter((p) => p.isConnected && p.bx)
    asksWidth.clear()
    ask(l.filter((p) => p.cw === undefined).map((p) => p.bx.id))
    for (const p of l)
      if (p.cw === undefined) {
        S.watch(p)
        p.cw = 0
        width(p, geo.get(p.bx.id)![2]!)
      }
    prepare()
  }
  if (selfs.size) {
    const l = [...selfs].filter((e) => e.isConnected && e.bx)
    selfs.clear()
    ask(l.map((e) => e.bx.id))
    for (const e of l) {
      S.watch(e)
      ownWidth(e, geo.get(e.bx.id)![2]!)
    }
    prepare()
  }
  for (let i = 0; needs.size && i < 3; i++) {
    const l = [...needs]
      .filter((e) => e.isConnected && e.bx)
      .map((e) => {
        let p = e.pseudo ? e.up : outOf(e) ? e.floats : e.parentElement
        while (p && (!p.bx || /^(inline|contents|table-row.*)$/.test(p.C.display))) p = p.parentElement
        return [e, p] as const
      })
      .filter((x) => x[1])
    needs.clear()
    ask([...new Set(l.map((x) => x[1].bx.id))])
    for (const [e, p] of l) {
      S.watch(p)
      ;(p.based ??= new Set()).add(e)
      const g = (k: string) => len(get(p.C, k), p.C.inh.fs)?.p ?? 0,
        w = geo.get(p.bx.id)![2]! - (outOf(e) ? 0 : g("padding-left") + g("padding-right"))
      const h = geo.get(p.bx.id)![3]! - (outOf(e) ? 0 : g("padding-top") + g("padding-bottom"))
      if (w > 0 && (w !== e.base || h !== e.baseH)) {
        e.base = w
        e.baseH = h
        dirty.add(e)
      }
    }
    if (dirty.size) prepare()
  }
  S.beforeSend?.()
  if (S.ops.length) {
    if (G.__whyOn) note()
    const t = performance.now()
    geo.clear()
    G.__host("batch", JSON.stringify(S.ops))
    S.ops = []
    S.okAt = 0
    times.send += performance.now() - t
    span("encode", t)
  }
  goal()
  if (!shown && document.getElementById("root")?.first) {
    shown = true
    G.__host("shown", "")
  }
}

let shown = false
