import { later, prepare } from "../box/flush.ts"
import { S } from "../box/state.ts"
import { document } from "../dom/document.ts"
import { moveFocus } from "../dom/focus.ts"
import { hooks } from "../dom/hooks.ts"
import { elementOf, onHostEvent } from "../host/events.ts"

export function install() {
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
