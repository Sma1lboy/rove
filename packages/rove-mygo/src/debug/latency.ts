import { times } from "../box/state.ts"
import { document } from "../dom/document.ts"
const G = globalThis as any

const LAT: any[] | undefined = G.__lat

export const span = (k: string, a: number, note = "") => {
  if (LAT) LAT.push(`${k}\t${a.toFixed(3)}\t${performance.now().toFixed(3)}\t${note}\n`)
}

export const goal = () => {
  if (!LAT || !G.__goal) return
  let ok = false
  try {
    ok = G.__goal.ok()
  } catch {}
  if (ok) {
    if (G.__domMs) LAT.push(`dom\t${G.__domMs()}\n`)
    const n = G.__goal.name
    if (!G.__goal.keep) G.__goal = null
    G.__host("lat", `goal\n${n}`)
  }
}

G.__timeDom = () => {
  let depth = 0,
    ms = 0,
    calls = 0
  const mine = () => times.style + times.box + times.wait + times.send
  const per: any = (G.__domPer = {})
  const wrap = (f: any, nm = "") =>
    function (this: any, ...a: any[]) {
      if (depth) return f.apply(this, a)
      depth = 1
      const m = mine(),
        t = performance.now()
      try {
        return f.apply(this, a)
      } finally {
        const d = performance.now() - t - (mine() - m)
        ms += d
        const x = (per[nm] ??= [0, 0])
        x[0] += d
        x[1]++
        calls++
        depth = 0
      }
    }
  const seen = new Set<any>(),
    doc: any = document
  for (const C of [
    G.Node,
    G.Element,
    G.Text,
    G.HTMLTextAreaElement,
    G.HTMLImageElement,
    G.HTMLFormElement,
    Object.getPrototypeOf(doc).constructor,
  ])
    for (let p = C.prototype; p && p !== Object.prototype; p = Object.getPrototypeOf(p)) {
      if (seen.has(p)) continue
      seen.add(p)
      for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(p)) as any) {
        if (k === "constructor" || k === "dispatchEvent" || k === "fire" || !d.configurable) continue
        if (typeof d.value === "function") d.value = wrap(d.value, k)
        if (d.get) d.get = wrap(d.get, `get ${k}`)
        if (d.set) d.set = wrap(d.set, `set ${k}`)
        Object.defineProperty(p, k, d)
      }
    }
  const noop = wrap(() => {})
  for (let i = 0; i < 20000; i++) noop()
  ms = 0
  for (let i = 0; i < 20000; i++) noop()
  const inside = ms / 20000
  const t = performance.now()
  for (let i = 0; i < 20000; i++) noop()
  const whole = (performance.now() - t) / 20000
  ms = calls = 0
  G.__domReset = () => {
    ms = calls = 0
    for (const k in per) delete per[k]
    return 1
  }
  G.__domMs = () => `${(ms - calls * inside).toFixed(3)}\t${(calls * (whole - inside)).toFixed(3)}\t${calls}`
  return [inside, whole]
}

G.__latDump = () => {
  G.__host("lat", `spans\n${LAT!.join("")}`)
  LAT!.length = 0
  G.__host("lat", "dump\n")
  return 1
}
