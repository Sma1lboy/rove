import { addDefaultAction } from "../host/default-actions.ts"
import { pointerAt } from "./editing-dom.ts"
import { finish } from "./editing-input.ts"
import { forgetColumn, paragraphAt, wordAt } from "./editing-move.ts"
import { type Place, hostOf, placeFromPoint } from "./editing-place.ts"

const G = globalThis as any
type Pair = [Place, Place]

let holding: { host: any; unit: (place: Place) => Pair; start: Pair } | null = null

const before = (a: Place, b: Place): boolean => {
  const range = new G.Range(b.node)
  range.setStart(b.node, b.offset)
  range.collapse(true)
  return range.comparePoint(a.node, a.offset) < 0
}

const select = (from: Place, to: Place) => G.getSelection().setBaseAndExtent(from.node, from.offset, to.node, to.offset)

function press(target: any, event: any): boolean | undefined {
  const host = hostOf(target)
  if (!host || event.button !== 0) return undefined
  finish(null)
  forgetColumn()
  host.focus({ preventScroll: true })
  const place = placeFromPoint(host, event.clientX, event.clientY)
  if (!place) return true
  const selection = G.getSelection()
  if (event.shiftKey && host.contains(selection.anchorNode)) {
    const anchor = { node: selection.anchorNode, offset: selection.anchorOffset }
    holding = { host, unit: (p) => [p, p], start: [anchor, anchor] }
    select(anchor, place)
    return true
  }
  const unit = event.detail === 2 ? wordAt : event.detail >= 3 ? paragraphAt : (p: Place): Pair => [p, p]
  const start = unit(place)
  holding = { host, unit, start }
  select(...start)
  return true
}

function drag(_: any, event: any): boolean | undefined {
  if (!holding) return undefined
  if (!event.buttons || !holding.host.isConnected) {
    holding = null
    return undefined
  }
  const { host, unit, start } = holding
  const place = placeFromPoint(host, event.clientX, event.clientY)
  if (!place) return true
  const [from, to] = unit(place)
  if (before(place, start[0])) select(start[1], from)
  else select(start[0], before(to, start[1]) ? start[1] : to)
  return true
}

export function install() {
  for (const type of ["pointerdown", "mousedown", "pointermove", "mousemove", "mouseup", "click"])
    G.addEventListener(type, pointerAt, { capture: true })
  addDefaultAction("mousedown", press)
  addDefaultAction("mousemove", drag)
  addDefaultAction("mouseup", () => {
    holding = null
    return undefined
  })
}
