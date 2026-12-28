import { document } from "../dom/document.ts"
import { addDefaultAction, dispatchWithDefault } from "../host/default-actions.ts"
import { type HostEvent, elementOf, onHostEvent } from "../host/events.ts"

const G = globalThis as any

function press(target: any, x: HostEvent) {
  const event = new G.KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    key: x.k,
    code: x.c || x.k,
    keyCode: 0,
    metaKey: !!(x.m & 8),
    ctrlKey: !!(x.m & 2),
    shiftKey: !!(x.m & 1),
    altKey: !!(x.m & 4),
    repeat: !!x.r,
    isComposing: !!target.composing,
  })
  const taken = performance.now()
  G.__keyTaken = 0
  if (!dispatchWithDefault(target, event)) G.__keyTaken = taken
}

function breakLine(target: any) {
  const { value, a, z } = target
  target.value = `${value.slice(0, a)}\n${value.slice(z)}`
  target.setSelectionRange(a + 1, a + 1)
  target.dispatchEvent(new G.InputEvent("input", { bubbles: true, inputType: "insertLineBreak" }))
}

export function install() {
  onHostEvent("key", (x) => {
    const target = x.i ? elementOf(x) : (document.activeElement ?? document.body)
    if (target) press(target, x)
  })
  addDefaultAction("keydown", (target, event) => {
    const { key } = event
    if (key === "Enter" && target.localName === "textarea" && target.bx) breakLine(target)
    else if (key === "Enter" && target.localName === "input") target.closest("form")?.requestSubmit()
    else if (/^(Enter| )$/.test(key) && /^(button|a|summary)$/.test(target.localName)) target.click()
    else return false
    return true
  })
}
