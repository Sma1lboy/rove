import { host } from "../globals/host.ts"
import { decode, encode } from "../worker/clone.ts"

const G = globalThis as any

// The scripts scripts/build-web.ts makes, by the file rove-web names.
const SCRIPTS: Record<string, string> = {
  "data.worker.ts": "data",
  "find.worker.ts": "find",
  "mermaid-worker.ts": "mermaid",
}
const live = new Map<number, NativeWorker>()
let seq = 0

const tell = (what: object) => host("worker", JSON.stringify(what))

class NativeWorker {
  id = ++seq
  onmessage: ((event: any) => void) | null = null
  onerror: ((event: any) => void) | null = null
  private listeners: [string, (event: any) => void][] = []
  constructor(url: any) {
    const name = SCRIPTS[String(url.href ?? url).replace(/^.*\//, "")]
    if (!name) throw new Error("Worker is not available")
    live.set(this.id, this)
    tell({ id: this.id, do: "start", name })
  }
  postMessage(data: unknown) {
    if (live.has(this.id)) tell({ id: this.id, do: "post", data: JSON.stringify({ d: encode(data) }) })
  }
  terminate() {
    if (live.delete(this.id)) tell({ id: this.id, do: "stop" })
  }
  addEventListener(type: string, listener: (event: any) => void) {
    this.listeners.push([type, listener])
  }
  removeEventListener(type: string, listener: (event: any) => void) {
    this.listeners = this.listeners.filter(([t, l]) => t !== type || l !== listener)
  }
  fire(type: "message" | "error", event: object) {
    this[`on${type}`]?.(event)
    for (const [t, listener] of this.listeners) if (t === type) listener(event)
  }
}

export function install() {
  G.Worker = NativeWorker
  G.__worker = ({ id, d, error }: { id: number; d?: string; error?: string }) => {
    const worker = live.get(id)
    if (error !== undefined) worker?.fire("error", { message: error, type: "error" })
    else worker?.fire("message", { data: decode(d!), type: "message" })
  }
}
