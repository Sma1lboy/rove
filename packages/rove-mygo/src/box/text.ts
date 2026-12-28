import { get } from "../css/cascade.ts"
import { colour } from "../css/colour.ts"
import { type Comp } from "../css/computed.ts"
import { len } from "../css/length.ts"
import { sid } from "./ops.ts"
import { type Item, S } from "./state.ts"
import { textStyle } from "./text-style.ts"
import { atomic, hoist, isText, kidsOf, outOf } from "./tree.ts"

export function runs(
  items: Item[],
  base: Comp,
  drawn?: (node: any, text: string) => void,
): { items: any[]; rich: boolean } {
  const out: any[] = []
  let rich = false,
    space = true,
    broke = false
  const walk = (x: any, chain: any[]) => {
    if (isText(x)) {
      const host: any = chain.at(-1),
        C: Comp = host?.C ?? base,
        v = C.inh.v,
        ws = v["white-space"]!
      let s = x.str
      if (/^(normal|nowrap)$/.test(ws)) {
        s = s.replace(/[\s]+/g, " ")
        if (space) s = s.replace(/^ /, "")
      } else if (ws === "pre-line") s = s.replace(/[ \t]+/g, " ")
      if (!s) return
      broke = false
      space = / $|\n$/.test(s)
      if (v["text-transform"] === "uppercase") s = s.toUpperCase()
      else if (v["text-transform"] === "capitalize") s = s.replace(/\b\w/g, (c: string) => c.toUpperCase())
      drawn?.(x, s)
      const o: any = {}
      textStyle(o, v, C.inh.fs, base.inh.v, base.inh.fs)
      delete o.ta
      delete o.lh
      delete o.nw
      delete o.us
      let box = 0,
        click = 0
      for (const e of chain) {
        const g = (p: string) => get(e.C, p),
          fs = e.C.inh.fs,
          bg = colour(g("background-color"), e.C.inh.v.color)
        if (bg && !bg.endsWith("00")) {
          o.bg = bg
          box = e.ibx ??= ++S.boxSeq
          const r = len(g("border-top-left-radius"), fs)
          if (r) o.r = Array(4).fill(Math.min(r.p, 9999))
          o.p = ["top", "right", "bottom", "left"].map((k) => len(g(`padding-${k}`), fs)?.p ?? 0)
        }
        const td = g("text-decoration-line")
        if (td && td !== "none") o.td = td
        const ml = len(g("margin-left"), fs)?.p ?? 0,
          mr = len(g("margin-right"), fs)?.p ?? 0
        if (ml || mr) o.m = [0, mr, 0, ml]
        if (e.localName === "a" || e.localName === "button") click = e.nid
      }
      if (click) rich = true
      const id = Object.keys(o).length ? sid(o) : 0,
        p = out.at(-1)
      if (p && typeof p[0] === "string" && p[1] === id && p[2] === box && p[3] === click) p[0] += s
      else out.push([s, id, box, click])
    } else if (x.localName === "br") {
      drawn?.(null, "\n")
      out.push(["\n", 0, 0, 0])
      space = broke = true
    } else if (atomic(x)) {
      rich = true
      space = broke = false
      drawn?.(null, "\uFFFC")
      const id = x.bx && !x.bd && x.pd === "inline" ? x.bx.id : S.build(x, "inline")
      if (id) out.push([id])
    } else
      for (const c of kidsOf(x))
        if (!outOf(c)) {
          chain.push(x)
          walk(c, chain)
          chain.pop()
        } else hoist(c as any)
  }
  for (const x of items) walk(x, [])
  if (broke) {
    if (out.length > 1) out.pop()
    else out[0] = ["\u200b", 0, 0, 0]
  }
  const z = out.at(-1)
  if (z && typeof z[0] === "string" && /^(normal|nowrap)$/.test(base.inh.v["white-space"]!)) {
    z[0] = z[0].replace(/ $/, "")
    if (!z[0]) out.pop()
  }
  return { items: out, rich }
}

export const ellipsis = (C: Comp) => {
  const o: any = {}
  if (/^trim-both cap alphabetic/.test(get(C, "text-box") ?? "")) o.trim = true
  if (get(C, "text-overflow") === "ellipsis" && C.inh.v["white-space"] === "nowrap") o.one = true
  const n = +(get(C, "-webkit-line-clamp") ?? 0)
  if (n) o.lines = n
  if (get(C, "text-wrap") === "balance") o.bal = true
  return o
}
