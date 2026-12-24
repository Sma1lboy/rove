import { afterEach, beforeEach, expect } from "bun:test"
import { BridgeClient } from "../../src/bridge.ts"

export class FakeSocket {
  static readonly OPEN = 1
  static all: FakeSocket[] = []
  static hello: object = { protocol: 1 }
  readyState = 0
  sent: { id: number; op: string; args?: unknown }[] = []
  arrived: string[] = []
  onopen: (() => void) | null = null
  onclose: (() => void) | null = null
  onmessage: ((ev: { data: string }) => void) | null = null
  constructor() {
    FakeSocket.all.push(this)
  }
  send(raw: string) {
    if (raw.startsWith("~")) this.arrived.push(raw)
    else this.sent.push(JSON.parse(raw))
  }
  close() {}
  open() {
    this.readyState = FakeSocket.OPEN
    this.onopen?.()
  }
  answerHello() {
    const req = this.sent.filter((s) => s.op === "hello").at(-1)
    if (req) this.onmessage?.({ data: JSON.stringify({ id: req.id, ok: true, result: FakeSocket.hello }) })
  }
}

let timers: { at: number; fn: () => void; id: number }[] = []
let now = 0
let nextTimer = 1
const listeners = new Map<string, (() => void)[]>()
const saved = { ws: globalThis.WebSocket, window: globalThis.window, document: globalThis.document, now: Date.now }

export function advance(ms: number) {
  now += ms
  for (;;) {
    const due = timers.filter((t) => t.at <= now).sort((a, b) => a.at - b.at)[0]
    if (!due) return
    timers = timers.filter((t) => t !== due)
    due.fn()
  }
}

export function later(ms: number, fn: () => void) {
  timers.push({ at: now + ms, fn, id: nextTimer++ })
}

export function clockJumps(ms: number) {
  now += ms
}

export function dropAndWaitForRetry() {
  const n = FakeSocket.all.length
  FakeSocket.all.at(-1)?.onclose?.()
  while (FakeSocket.all.length === n) advance(100)
}

export function wake(...events: string[]) {
  for (const name of events.length ? events : ["visibilitychange"]) for (const fn of listeners.get(name) ?? []) fn()
}

export function hellos(ws = FakeSocket.all[0]) {
  return ws.sent.filter((s) => s.op === "hello").length
}

export function push(ws = FakeSocket.all[0]) {
  ws.onmessage?.({ data: JSON.stringify({ event: "tasks.changed", data: {} }) })
}

export function fakePage() {
  beforeEach(() => {
    FakeSocket.all = []
    FakeSocket.hello = { protocol: 1 }
    timers = []
    now = 1_000_000
    Date.now = () => now
    listeners.clear()
    const on = (name: string, fn: () => void) => listeners.set(name, [...(listeners.get(name) ?? []), fn])
    Object.assign(globalThis, {
      WebSocket: FakeSocket,
      document: { visibilityState: "visible", addEventListener: on },
      window: {
        addEventListener: on,
        setTimeout: (fn: () => void, ms: number) => {
          timers.push({ at: now + ms, fn, id: nextTimer })
          return nextTimer++
        },
        clearTimeout: (id: number) => {
          timers = timers.filter((t) => t.id !== id)
        },
      },
    })
  })

  afterEach(() => {
    Object.assign(globalThis, { WebSocket: saved.ws, window: saved.window, document: saved.document })
    Date.now = saved.now
  })
}

export async function connected(Client = BridgeClient): Promise<BridgeClient> {
  const client = new Client("ws://x/ws", "t")
  client.start()
  FakeSocket.all[0].open()
  FakeSocket.all[0].answerHello()
  await Promise.resolve()
  expect(client.conn.get().state).toBe("open")
  advance(5000)
  return client
}
