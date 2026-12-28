import { later, prepare } from "../box/flush.ts"
import { S } from "../box/state.ts"
import { document } from "../dom/document.ts"
import { canFocus, moveFocus } from "../dom/focus.ts"
import { hooks } from "../dom/hooks.ts"
import { addDefaultAction } from "../host/default-actions.ts"
import { elementOf, onHostEvent } from "../host/events.ts"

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

export function install() {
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
    S.ops.push(["f", (el?.bx ?? el?.closest?.("native-term")?.bx)?.id ?? 0])
    later()
  }
}
