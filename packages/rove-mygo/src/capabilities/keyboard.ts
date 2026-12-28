import { document } from "../dom/document.ts"
import { addDefaultAction, dispatchWithDefault } from "../host/default-actions.ts"
import { type HostEvent, elementOf, onHostEvent } from "../host/events.ts"

const G = globalThis as any

const NAMED: Record<string, number> = {
  Backspace: 8, Tab: 9, Enter: 13, Escape: 27, " ": 32, PageUp: 33, PageDown: 34, End: 35, Home: 36,
  ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46,
}

const keyCodeOf = (x: HostEvent): number => {
  const letter = /^(?:Key|Digit)(\w)$/.exec(x.c ?? "")?.[1]
  return NAMED[x.k] ?? letter?.charCodeAt(0) ?? 0
}

function press(target: any, x: HostEvent) {
  const event = new G.KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    key: x.k,
    code: x.c || x.k,
    keyCode: target.composing ? 229 : keyCodeOf(x),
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
