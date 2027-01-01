import { hooks } from "../dom/hooks.ts"
import { later, prepare } from "./flush.ts"
import { ZERO, ask, geo } from "./geometry.ts"
import { hiddenBy } from "./tree.ts"
import { S } from "./state.ts"

hooks.geo = (el: any) => {
  prepare()
  if (hiddenBy(el)) return ZERO
  let x = el
  while (x && !x.bx) x = x.parentElement
  if (!x || !el.isConnected) return ZERO
  if (S.ops.length !== S.okAt) geo.clear()
  let g = geo.get(x.bx.id)
  if (!g) {
    ask([x.bx.id])
    g = geo.get(x.bx.id)!
    if (x === el) {
      el.sx = g[8]
      el.sy = g[9]
    }
  }
  return g
}

hooks.scroll = (el: any) => {
  if (!el.bx) return
  const own = S.ops.length === S.okAt ? geo.get(el.bx.id) : undefined
  geo.clear()
  S.ops.push(["sc", el.bx.id, el.sx, el.sy])
  if (own) {
    own[8] = el.sx
    own[9] = el.sy
    geo.set(el.bx.id, own)
    S.okAt = S.ops.length
  }
  later()
}
