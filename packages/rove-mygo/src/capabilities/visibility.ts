import { document } from "../dom/document.ts"
import { onHostEvent } from "../host/events.ts"

const G = globalThis as any

export function install() {
  let focused = true
  document.hasFocus = () => focused
  onHostEvent("visible", (x) => {
    document.hidden = !x.on
    document.visibilityState = x.on ? "visible" : "hidden"
    document.dispatchEvent(new G.Event("visibilitychange", { bubbles: true }))
  })
  onHostEvent("focused", (x) => {
    focused = x.on
    G.dispatchEvent(new G.Event(x.on ? "focus" : "blur"))
  })
}
