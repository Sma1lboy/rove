import { byId } from "../box/state.ts"
import { document } from "../dom/document.ts"

export interface HostEvent {
  t: string
  [key: string]: any
}
type Handler = (event: HostEvent) => void

const G = globalThis as any
const handlers = new Map<string, Handler>()

export function onHostEvent(type: string, handler: Handler) {
  if (handlers.has(type)) throw new Error(`host event ${type} already has a handler`)
  handlers.set(type, handler)
}

export function elementOf(event: HostEvent): any {
  const el = event.nid ? byNodeId(document, event.nid) : byId.get(event.i)?.el
  return el?.pseudo ? el.up : el
}

function byNodeId(parent: any, nid: number): any {
  for (let c = parent.first; c; c = c.next) {
    if (c.nid === nid) return c
    const inside = byNodeId(c, nid)
    if (inside) return inside
  }
}

G.__event = (event: HostEvent) => handlers.get(event.t)?.(event)
