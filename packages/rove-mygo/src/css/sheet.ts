import sheet from "../../.build/sheet.json"
import { type Compound, type Selector } from "./selector-parse.ts"

export const rules = (sheet as any).rules as [string, string, 1?][][]

export const keyframes = ((sheet as any).keyframes ?? {}) as Record<string, [number, Record<string, string>][]>

export const props = (sheet as any).props as Record<string, [number, string | null]>

export interface Entry {
  s: Selector
  rule: number
  rank: number
  media?: string[]
  simple: boolean
  state: string[]
  struct: boolean
  has: boolean
  need: string[]
  cq?: string[]
  rel: string[]
  odd?: boolean
}

export const relNames = new Set<string>(),
  hasNames = new Set<string>()

const STATE = /^(hover|active|focus|focus-visible|focus-within)$/,
  STRUCT = /child$|-of-type$|^empty$/

export const asked = new Set<string>(["lang"])

export let ids = false

const ODD = /^(checked|placeholder-shown|scope|lang)$/

export const groups = new Set<string>()

function scan(s: Selector, e: Entry, deep: boolean, inHas = false) {
  s.s.forEach((x: Compound, i) => {
    const rel = deep || i > 0
    for (const a of x.a ?? []) asked.add(a[0])
    if (x.i) ids = true
    if (x.k === "+" || x.k === "~") e.struct = true
    if (rel)
      for (const n of [...(x.c ?? []).map((c) => `.${c}`), ...(x.a ?? []).map((a) => a[0])]) {
        relNames.add(n)
        e.rel.push(n)
        if (inHas) hasNames.add(n)
      }
    for (const [n, arg] of x.p ?? []) {
      if (STATE.test(n)) {
        const k = `${i || deep ? "up" : "self"} ${n}`
        if (!e.state.includes(k)) e.state.push(k)
        if (i) for (const c of x.c ?? []) groups.add(c)
      }
      if (STRUCT.test(n)) e.struct = true
      if (n === "has") e.has = true
      if (ODD.test(n)) e.odd = true
      if (n === "open" || n === "disabled" || n === "enabled") asked.add(n === "open" ? n : "disabled")
      if (n === "open" || n === "disabled" || n === "enabled" || n === "checked") {
        const m = n === "enabled" ? "disabled" : n
        relNames.add(m)
        e.rel.push(m)
        if (inHas) hasNames.add(n)
      }
      if (Array.isArray(arg) && typeof arg[0] === "object") {
        for (const a of arg) scan(a, e, n === "has" || rel, inHas || n === "has")

        if (n === "is" || n === "where")
          for (const a of arg)
            a.s.forEach((y: Compound, j: number) => {
              if (j)
                for (const [m] of y.p ?? [])
                  if (STATE.test(m)) {
                    for (const [w, z] of y.p ?? [])
                      if (w === "where" || w === "is") for (const q of z) for (const c of q.s[0].c ?? []) groups.add(c)
                    for (const c of y.c ?? []) groups.add(c)
                  }
            })
      }
    }
  })
}

function must(s: Selector, out: string[]) {
  for (const x of s.s) {
    if (x.c) out.push(...x.c)
    for (const [n, a] of x.p ?? []) if ((n === "is" || n === "where") && a.length === 1) must(a[0], out)
  }
}

export const needed = new Set<string>(),
  seen = new Set<string>()

type Bucket = Map<string, Entry[]>

export const byClass: Bucket = new Map(),
  byTag: Bucket = new Map(),
  rest: Entry[] = []

export const pseudoOf: Record<string, { byClass: Bucket; rest: Entry[] }> = {
  before: { byClass: new Map(), rest: [] },
  after: { byClass: new Map(), rest: [] },
  placeholder: { byClass: new Map(), rest: [] },
}
;((sheet as any).sels as [Selector, number, string[]?][]).forEach(([s, rule, media], rank) => {
  const e: Entry = {
      s,
      rule,
      rank,
      ...(media && { media }),
      simple: false,
      state: [],
      struct: false,
      has: false,
      need: [],
      rel: [],
    },
    x = s.s[0]!
  const cq = media?.filter((q) => q[0] === "@")
  if (cq?.length) {
    e.cq = cq
    e.rel.push("@")
  }
  must(s, e.need)
  for (const n of e.need) needed.add(n)
  scan(s, e, false)
  e.simple = s.s.length === 1 && x.c?.length === 1 && !x.t && !x.i && !x.a && !x.p
  const put = (m: Bucket, k: string) => {
    const l = m.get(k)
    l ? l.push(e) : m.set(k, [e])
  }
  if (s.e) {
    const p = pseudoOf[s.e]!
    x.c ? put(p.byClass, x.c[0]!) : p.rest.push(e)
  } else if (x.c) put(byClass, x.c[0]!)
  else if (x.t) put(byTag, x.t)
  else rest.push(e)
})

export const byRank: Entry[] = []

for (const l of [
  ...byClass.values(),
  ...byTag.values(),
  rest,
  ...Object.values(pseudoOf).flatMap((p) => [...p.byClass.values(), p.rest]),
])
  for (const e of l) byRank[e.rank] = e
