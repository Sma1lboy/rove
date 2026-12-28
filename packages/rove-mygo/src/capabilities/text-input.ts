import { flush, later, prepare } from "../box/flush.ts"
import { geo } from "../box/geometry.ts"
import { S } from "../box/state.ts"
import { document } from "../dom/document.ts"
import { hooks } from "../dom/hooks.ts"
import { elementOf, onHostEvent } from "../host/events.ts"

const G = globalThis as any

function composition(target: any, now: boolean) {
  const was = !!target.composing
  target.composing = now
  const tell = (type: string) => target.dispatchEvent(new G.CompositionEvent(type, { bubbles: true, data: "" }))
  if (now && !was) tell("compositionstart")
  if (now) tell("compositionupdate")
  if (!now && was) tell("compositionend")
}

export function install() {
  onHostEvent("input", (x) => {
    const target = elementOf(x)
    if (!target) return
    geo.clear()
    target.bx.edited = x.n
    target.val = x.v
    target.dirty = true
    target.a = x.a
    target.z = x.z
    composition(target, x.c)
    const inputType = x.c ? "insertCompositionText" : "insertText"
    target.dispatchEvent(new G.InputEvent("input", { bubbles: true, data: null, inputType, isComposing: !!x.c }))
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
    if (!/^(area|field)$/.test(el.bx?.kind)) return
    S.ops.push(["v", el.bx.id, el.value, el.bx.edited ?? 0])
    later()
  }
  hooks.select = (el: any) => {
    if (!el.bx) return
    S.ops.push(["sel", el.bx.id, el.a, el.z, el.bx.edited ?? 0])
    later()
  }
}
