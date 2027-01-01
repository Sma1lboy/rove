import { later, ownWidth, width } from "../box/flush.ts"
import { geo } from "../box/geometry.ts"
import { byId, dirty, needs, sizes } from "../box/state.ts"
import { onHostEvent } from "../host/events.ts"

const G = globalThis as any
const moved = (a: number, b: number) => Math.abs(a - b) > 0.01

export function install() {
  onHostEvent("geo", (x) => {
    geo.clear()
    for (const [id, w, h, sx, sy, scrolled] of x.l) {
      const el = byId.get(id)?.el
      if (!el?.isConnected) continue
      if (scrolled) {
        el.sx = sx
        el.sy = sy
        el.dispatchEvent(new G.Event("scroll"))
      }
      const s = sizes.get(el)
      if (s && (moved(s.w, w) || moved(s.h, h))) resizedTo(el, s, w, h)
    }
  })
}

function resizedTo(el: any, s: { w: number; h: number; by: Set<any> }, w: number, h: number) {
  s.w = w
  s.h = h
  for (const o of s.by) {
    o.got.add(el)
    o.soon()
  }
  if (el.cw !== undefined) width(el, w)
  if (el.own !== undefined) {
    ownWidth(el, w)
    if (dirty.size) later()
  }
  if (el.based) {
    for (const e of el.based) e.isConnected ? needs.add(e) : el.based.delete(e)
    later()
  }
}
