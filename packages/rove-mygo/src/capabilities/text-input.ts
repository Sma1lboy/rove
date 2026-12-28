import { flush, later, prepare } from "../box/flush.ts"
import { geo } from "../box/geometry.ts"
import { S } from "../box/state.ts"
import { document } from "../dom/document.ts"
import { hooks } from "../dom/hooks.ts"
import { elementOf, onHostEvent } from "../host/events.ts"

const G = globalThis as any

export function install() {
  onHostEvent("input", (x) => {
    const target = elementOf(x)
    if (!target) return
    geo.clear()
    target.val = x.v
    target.dirty = true
    target.a = x.a
    target.z = x.z
    target.dispatchEvent(new G.InputEvent("input", { bubbles: true, data: null, inputType: "insertText" }))
    target.dispatchEvent(new G.Event("select", { bubbles: true }))
    document.dispatchEvent(new G.Event("selectionchange"))
    flush()
  })
  onHostEvent("sel", (x) => {
    const target = elementOf(x)
    if (!target) return
    target.a = x.a
    target.z = x.z
    target.dispatchEvent(new G.Event("select", { bubbles: true }))
  })
  hooks.value = (el: any) => {
    prepare()
    if (!el.bx) return
    S.ops.push(["v", el.bx.id, el.value])
    later()
  }
  hooks.select = (el: any) => {
    if (!el.bx) return
    S.ops.push(["sel", el.bx.id, el.a, el.z])
    later()
  }
}
