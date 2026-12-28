// What a worker's script finds around it. There is no window and no document.
import "../globals/timers.ts"
import "../globals/url.ts"
import "../globals/encoding.ts"
import { decode, encode } from "./clone.ts"

const G = globalThis as any
G.self = G

G.console = Object.fromEntries(["log", "info", "warn", "error", "debug", "trace"].map((level) => [level, () => {}]))
G.performance ??= { now: () => G.__now(), mark() {}, measure() {} }

const listeners: ((event: any) => void)[] = []
G.addEventListener = (type: string, listener: (event: any) => void) => {
  if (type === "message") listeners.push(listener)
}
G.removeEventListener = () => {}

G.__message = ({ d }: { d: string }) => {
  const event = { data: decode(d), type: "message" }
  G.onmessage?.(event)
  for (const listener of listeners) listener(event)
}

G.postMessage = (data: unknown) => G.__post(JSON.stringify(encode(data)))
