import { later, prepare } from "../box/flush.ts"
import { S } from "../box/state.ts"
import { document } from "../dom/document.ts"
import { canFocus, moveFocus, tabStops } from "../dom/focus.ts"
import { hooks } from "../dom/hooks.ts"
import { addDefaultAction } from "../host/default-actions.ts"
import { elementOf, onHostEvent } from "../host/events.ts"

const G = globalThis as any

function focusTarget(pressed: any): any {
  for (let el = pressed; el; el = el.parentElement) {
    if (el.localName === "native-term") return el.first
    if (canFocus(el)) return el
    if (el.localName === "label") return el.querySelector("input,textarea,select,button")
  }
  return null
}

export function setFocus(el: any) {
  if ((document.active ?? null) === el) return
  moveFocus(el)
  hooks.focus(el)
}

let byKey = false
const shown = (el: any) => byKey || /^(textarea|input)$/.test(el.localName)

function step(back: boolean) {
  const stops = tabStops(document.documentElement)
  const at = stops.indexOf(document.active)
  const next = at < 0 ? (back ? stops.at(-1) : stops[0]) : stops[(at + (back ? -1 : 1) + stops.length) % stops.length]
  if (!next) return
  setFocus(next)
  next.scrollIntoView({ block: "nearest" })
}

export function install() {
  Object.assign(G.Node, { DOCUMENT_POSITION_PRECEDING: 2, DOCUMENT_POSITION_FOLLOWING: 4 })
  G.addEventListener("pointerdown", () => (byKey = false), true)
  G.addEventListener("keydown", () => (byKey = true), true)
  addDefaultAction("keydown", (_, event) => {
    if (event.key !== "Tab" || event.metaKey || event.ctrlKey || event.altKey) return false
    G.__flushStyle()
    step(event.shiftKey)
    return true
  })
  addDefaultAction("mousedown", (pressed) => {
    setFocus(focusTarget(pressed))
    return undefined
  })
  onHostEvent("focus", (x) => {
    const el = elementOf(x)
    if (!el) return
    const target = el.localName === "native-term" ? el.first : el
    moveFocus(x.on ? target : document.active === target ? null : document.active)
  })
  hooks.focus = (el: any) => {
    prepare()
    S.ops.push(["f", (el?.bx ?? el?.closest?.("native-term")?.bx)?.id ?? 0, el && shown(el) ? 1 : 0])
    later()
  }
}
