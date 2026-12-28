import { El } from "../dom/element.ts"
import { get } from "./cascade.ts"
import { mediaOk } from "./media.ts"
import { assume, match, matchAs } from "./selector-match.ts"
import { type Entry, asked, byClass, byTag, ids, pseudoOf, rest, seen } from "./sheet.ts"
import { stats } from "./stats.ts"

interface Cand {
  list: Entry[]
  struct: boolean
  has: boolean
  state: string[]
  rel: Set<string>
  fixed?: string
  memo: boolean
  odd: Entry[]
}

const cands = new Map<string, Cand>()

const owns = new Map<string, number>(),
  spots = new Map<number, number>()

let byOwn: Record<string, Cand>[] = [],
  byspot = new Map<number, string>()

export const forget = () => {
  cands.clear()
  byOwn = []
  byspot.clear()
}

function ownOf(el: any): number {
  if (el.own_) return el.own_
  let k = `${el.localName}|${el.at.get("class") ?? ""}`
  for (const [n, v] of el.at) if (asked.has(n) || (ids && n === "id")) k += `|${n}=${v}`
  let i = owns.get(k)
  if (!i) owns.set(k, (i = owns.size + 1))
  return (el.own_ = i)
}

export function spotOf(el: any, up: number): number {
  const k = up * 1e6 + ownOf(el)
  let i = spots.get(k)
  if (!i) spots.set(k, (i = spots.size + 1))
  return (el.spot = i)
}

export function candidates(el: El, which?: string): Cand {
  const o = ownOf(el),
    l = (byOwn[o] ??= {}),
    w = which ?? "self"
  return (l[w] ??= gather(el, which))
}

function gather(el: El, which?: string): Cand {
  const cls = el.at.get("class") ?? "",
    key = which ? `${which}|${cls}` : `${el.localName}|${cls}`
  let c = cands.get(key)
  if (c) return c
  const list: Entry[] = [],
    src = which ? pseudoOf[which]! : { byClass, rest }
  for (const k of el.classSet) for (const e of src.byClass.get(k) ?? []) list.push(e)
  if (!which) for (const e of byTag.get(el.localName) ?? []) list.push(e)
  for (const e of src.rest) list.push(e)
  const top = el.localName === "html"
  const ok = list
    .filter(
      (e) =>
        (top || !e.s.s[0]!.p?.some((p) => p[0] === "root")) &&
        e.need.every((n) => seen.has(n)) &&
        (!e.media || mediaOk(e.media)),
    )
    .sort((a, b) => a.rank - b.rank)
  c = {
    list: ok,
    struct: ok.some((e) => e.struct),
    has: ok.some((e) => e.has),
    state: [...new Set(ok.flatMap((e) => e.state))],
    rel: new Set(ok.flatMap((e) => e.rel)),
    odd: ok.filter((e) => e.struct || e.has || e.odd || e.cq),
    memo: ok.every((e) => !(e.struct || e.has || e.odd || e.cq) || !e.state.length),
  }
  if (ok.every((e) => e.simple && !e.cq)) c.fixed = ok.map((e) => `${e.rank} `).join("")
  cands.set(key, c)
  return c
}

export const asksWidth = new Set<any>()

function containerOk(el: any, l: string[]): boolean {
  return l.every((q) => {
    const m = /^@container\s+([\w-]*)\s*\(width\s*(<=|>=|<|>)\s*([\d.]+)(px|rem)\)$/.exec(q)
    if (!m) return q[0] !== "@"
    for (let p = el.parentElement; p; p = p.parentElement)
      if (p.C && /size/.test(get(p.C, "container-type") ?? "") && (!m[1] || get(p.C, "container-name") === m[1])) {
        asksWidth.add(p)
        if (p.cw === undefined) return false
        const n = +m[3]! * (m[4] === "rem" ? 16 : 1)
        return m[2] === "<" ? p.cw < n : m[2] === ">" ? p.cw > n : m[2] === "<=" ? p.cw <= n : p.cw >= n
      }
    return false
  })
}

export function matched(el: El, which?: string): string {
  const c = candidates(el, which)
  if (c.fixed !== undefined) return c.fixed
  const at =
    c.memo && !c.odd.some((e) => (which ? match(el, e.s) : matchAs(el, e.s)) && (!e.cq || containerOk(el, e.cq)))
      ? (el as any).spot * 4 + (which ? (which === "before" ? 1 : which === "after" ? 2 : 3) : 0)
      : 0
  if (at) {
    const m = byspot.get(at)
    if (m !== undefined) return m
  }
  const m = matchAll(el, c, which)
  if (at) byspot.set(at, m)
  return m
}

function matchAll(el: El, c: Cand, which?: string): string {
  stats.matched++
  let base = ""
  for (const e of c.list)
    if ((e.simple || (which ? match(el, e.s) : matchAs(el, e.s))) && (!e.cq || containerOk(el, e.cq)))
      base += `${e.rank} `
  if (!c.state.length) return base
  for (const st of c.state) {
    const [where, kind] = st.split(" ") as ["self" | "up", string]
    assume[where] = kind
    let more = ""
    for (const e of c.list) if (e.state.includes(st) && matchAs(el, e.s)) more += `${e.rank} `
    assume[where] = ""
    if (more) base += `|${st}:${more}`
  }
  return base
}
