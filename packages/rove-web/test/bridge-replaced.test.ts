import { afterEach, beforeEach, expect, test } from "bun:test"
import { BridgeClient } from "../src/bridge.ts"

class FakeSocket {
  static readonly OPEN = 1
  static all: FakeSocket[] = []
  readyState = 0
  sent: { id: number; op: string }[] = []
  onopen: (() => void) | null = null
  onclose: ((ev: { code: number }) => void) | null = null
  onmessage: ((ev: { data: string }) => void) | null = null
  constructor() {
    FakeSocket.all.push(this)
  }
  send(raw: string) {
    this.sent.push(JSON.parse(raw))
  }
  close() {}
  open() {
    this.readyState = 1
    this.onopen?.()
  }
  answerHello() {
    const req = this.sent.filter((s) => s.op === "hello").at(-1)
    if (req) this.onmessage?.({ data: JSON.stringify({ id: req.id, ok: true, result: { protocol: 1 } }) })
  }
}

const saved = {
  ws: globalThis.WebSocket,
  window: globalThis.window,
  document: globalThis.document,
  localStorage: globalThis.localStorage,
}
const store = new Map<string, string>()
let timers = 0

beforeEach(() => {
  FakeSocket.all = []
  timers = 0
  store.clear()
  store.set("rove.bridge.token", "t")
  Object.assign(globalThis, {
    WebSocket: FakeSocket,
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    },
    document: { visibilityState: "visible", addEventListener: () => {} },
    window: {
      addEventListener: () => {},
      setTimeout: () => {
        timers++
        return timers
      },
      clearTimeout: () => {},
    },
  })
})

afterEach(() => {
  Object.assign(globalThis, {
    WebSocket: saved.ws,
    window: saved.window,
    document: saved.document,
    localStorage: saved.localStorage,
  })
})

const GONE = [
  'ENOENT reading "/opt/lib/node_modules/@sma1lboy/rove/dist/cli/chunk-6jk3aajz.js"',
  "Cannot find module '/opt/lib/node_modules/@sma1lboy/rove/dist/cli/chunk-6jk3aajz.js' from '/opt/lib/x.js'",
]

test.each([
  [GONE[0] as string, true],
  [GONE[1] as string, true],
  ["ENOENT: no such file or directory, open '/work/app/README.md'", false],
])("%s: asks for a restart only when Rove's own file is gone", async (message, updated) => {
  const client = new BridgeClient("ws://x/ws", "t")
  client.start()
  const socket = FakeSocket.all[0] as FakeSocket
  socket.open()
  socket.answerHello()
  await Promise.resolve()
  const refused = client.request("task.get").catch((err: Error) => err)
  const id = socket.sent.at(-1)?.id
  socket.onmessage?.({ data: JSON.stringify({ id, ok: false, error: { code: "INTERNAL", message } }) })
  expect(((await refused) as Error).message).toBe(
    updated ? "Rove was updated. Restart the daemon to continue." : message,
  )
  expect(client.replaced.get()).toBe(updated)
})
