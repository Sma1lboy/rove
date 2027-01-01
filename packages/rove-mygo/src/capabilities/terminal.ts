import { onHostEvent } from "../host/events.ts"

const G = globalThis as any

export function install() {
  onHostEvent("term", (x) => G.__term?.(x))
}
