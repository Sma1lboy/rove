import { geo } from "../box/geometry.ts"
import { resized } from "../css/restyle.ts"
import { document } from "../dom/document.ts"
import { onHostEvent } from "../host/events.ts"

const G = globalThis as any

export function install() {
  onHostEvent("full", (x) => document.documentElement.setAttribute("data-shell", x.on ? "mac-full" : "mac-inset"))
  onHostEvent("scheme", (x) => {
    G.__dark = x.dark
    resized()
  })
  onHostEvent("size", (x) => {
    G.innerWidth = x.w
    G.innerHeight = x.h
    geo.clear()
    resized()
    G.dispatchEvent(new G.Event("resize"))
    G.visualViewport.dispatchEvent(new G.Event("resize"))
  })
}
