import { get } from "../css/cascade.ts"
import { len } from "../css/length.ts"
import { disp, outOf } from "./tree.ts"

export const BLOCK = /^(block|list-item)$/,
  mpx = (x: any, side: string) => {
    const v = get(x.C, `margin-${side}`)
    return !v || v === "auto" || v.includes("%") ? 0 : (len(v, x.C.inh.fs)?.p ?? 0)
  }

const inFlow = (x: any, dir: "next" | "prev"): any => {
  for (let y = x; y; y = y[dir]) {
    if (y.nodeType === 8 || (y.nodeType === 3 && !y.str.trim())) continue
    if (y.nodeType === 3) return "line"
    const d = disp(y)
    if (d === "none" || outOf(y)) continue
    return BLOCK.test(d) || (/flex|grid|table/.test(d) && !/^inline/.test(d)) ? y : "line"
  }
  return null
}

const open_ = (x: any, side: "top" | "bottom") =>
  BLOCK.test(x.C.display) &&
  !outOf(x) &&
  (side === "top" ? !x.pb || x.pb.marker : !x.pa) &&
  !/auto|scroll|hidden|clip/.test(`${get(x.C, "overflow-x")}${get(x.C, "overflow-y")}`) &&
  !len(get(x.C, `padding-${side}`), 13)?.p &&
  /^(none|undefined)$/.test(`${get(x.C, `border-${side}-style`)}`) &&
  (side === "top" || (!get(x.C, "height") && !get(x.C, "min-height"))) &&
  (x.parentElement?.C ? BLOCK.test(x.parentElement.C.display) : false)

const outer = (x: any, side: "top" | "bottom"): number => {
  const own = mpx(x, side)
  if (!open_(x, side)) return own
  const k = inFlow(side === "top" ? x.first : x.last, side === "top" ? "next" : "prev")
  if (!k || k === "line") return own
  const c = outer(k, side)
  return own >= 0 && c >= 0 ? Math.max(own, c) : own + c
}

export function flowMargins(x: any): [number, number] {
  const prev = inFlow(x.prev, "prev"),
    next = inFlow(x.next, "next"),
    p = x.parentElement
  const t = !prev && open_(p, "top") ? 0 : outer(x, "top"),
    b = !next && open_(p, "bottom") ? 0 : outer(x, "bottom")
  const above = prev && prev !== "line" ? outer(prev, "bottom") : 0
  return [above > 0 && t > 0 ? Math.max(t, above) - above : t, b]
}
