import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { BridgeClient } from "../src/bridge.ts"
import { PART_BYTES, storeAttachment } from "../src/kanban/kanban-attach.ts"

class FakeSocket {
  static readonly OPEN = 1
  static all: FakeSocket[] = []
  readyState = 0
  sent: { id: number; op: string; args?: unknown }[] = []
  onopen: (() => void) | null = null
  onclose: (() => void) | null = null
  onmessage: ((ev: { data: string }) => void) | null = null
  constructor() {
    FakeSocket.all.push(this)
  }
  send(raw: string) {
    this.sent.push(JSON.parse(raw))
  }
  close() {}
  open() {
    this.readyState = FakeSocket.OPEN
    this.onopen?.()
  }
  answerHello() {
    const req = this.sent.filter((s) => s.op === "hello").at(-1)
    if (req) this.onmessage?.({ data: JSON.stringify({ id: req.id, ok: true, result: { protocol: 1 } }) })
  }
}

let timers: { at: number; fn: () => void; id: number }[] = []
let now = 0
let nextTimer = 1
const listeners = new Map<string, (() => void)[]>()
const saved = { ws: globalThis.WebSocket, window: globalThis.window, document: globalThis.document, now: Date.now }

function advance(ms: number) {
  now += ms
  for (;;) {
    const due = timers.filter((t) => t.at <= now).sort((a, b) => a.at - b.at)[0]
    if (!due) return
    timers = timers.filter((t) => t !== due)
    due.fn()
  }
}

function dropAndWaitForRetry() {
  const n = FakeSocket.all.length
  FakeSocket.all.at(-1)?.onclose?.()
  while (FakeSocket.all.length === n) advance(100)
}

function wake(...events: string[]) {
  for (const name of events.length ? events : ["visibilitychange"]) for (const fn of listeners.get(name) ?? []) fn()
}

function hellos(ws = FakeSocket.all[0]) {
  return ws.sent.filter((s) => s.op === "hello").length
}

function push(ws = FakeSocket.all[0]) {
  ws.onmessage?.({ data: JSON.stringify({ event: "tasks.changed", data: {} }) })
}

beforeEach(() => {
  FakeSocket.all = []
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

async function connected(): Promise<BridgeClient> {
  const client = new BridgeClient("ws://x/ws", "t")
  client.start()
  FakeSocket.all[0].open()
  FakeSocket.all[0].answerHello()
  await Promise.resolve()
  expect(client.conn.get().state).toBe("open")
  advance(5000)
  return client
}

describe("a page coming back from sleep", () => {
  test("drops a socket that no longer answers and reconnects", async () => {
    const client = await connected()
    wake()
    advance(7999)
    expect(client.conn.get().state).toBe("open")
    advance(1)
    expect(client.conn.get().state).toBe("retrying")
    advance(500)
    expect(FakeSocket.all).toHaveLength(2)
  })

  test("keeps a socket that answers", async () => {
    const client = await connected()
    wake()
    FakeSocket.all[0].answerHello()
    await Promise.resolve()
    advance(10_000)
    expect(client.conn.get().state).toBe("open")
    expect(FakeSocket.all).toHaveLength(1)
  })

  test("skips the rest of a long backoff", async () => {
    await connected()
    dropAndWaitForRetry()
    dropAndWaitForRetry()
    dropAndWaitForRetry()
    dropAndWaitForRetry()
    dropAndWaitForRetry()
    const before = FakeSocket.all.length
    FakeSocket.all.at(-1)?.onclose?.()
    wake()
    expect(FakeSocket.all).toHaveLength(before + 1)
  })

  test("a close during the probe counts once", async () => {
    const client = await connected()
    wake()
    FakeSocket.all[0].onclose?.()
    advance(8000)
    expect(client.conn.get().failures).toBe(1)
    expect(FakeSocket.all).toHaveLength(2)
  })
})

describe("one foreground on a phone", () => {
  test("sends one probe for the burst of wake events", async () => {
    await connected()
    wake("visibilitychange", "pageshow", "online")
    FakeSocket.all[0].answerHello()
    await Promise.resolve()
    wake("visibilitychange", "pageshow")
    expect(hellos()).toBe(2)
  })

  test("does not probe a socket it just heard from", async () => {
    await connected()
    push()
    wake("visibilitychange", "pageshow", "online")
    expect(hellos()).toBe(1)
  })

  test("a slow answer is fine while anything else keeps arriving", async () => {
    const client = await connected()
    wake()
    for (let i = 0; i < 4; i++) {
      advance(5000)
      push()
    }
    expect(client.conn.get().state).toBe("open")
    expect(FakeSocket.all).toHaveLength(1)
  })
})

describe("a socket that dies without closing while the page stays open", () => {
  test("is noticed after a long spell of silence and replaced", async () => {
    const client = await connected()
    advance(20_000)
    expect(hellos()).toBe(1)
    advance(10_000)
    expect(hellos()).toBe(2)
    advance(8000)
    expect(client.conn.get().state).toBe("retrying")
    advance(500)
    expect(FakeSocket.all).toHaveLength(2)
  })

  test("is noticed within seconds of the next thing the user does after a few quiet seconds", async () => {
    const client = await connected()
    client.request("task.tabs").catch(() => {})
    expect(FakeSocket.all[0].sent.map((s) => s.op)).toEqual(["hello", "task.tabs", "hello"])
    advance(8100)
    expect(client.conn.get().state).toBe("retrying")
  })

  test("a user acting on a lively socket sends no probe", async () => {
    const client = await connected()
    for (let i = 0; i < 5; i++) {
      push()
      advance(3000)
      client.request("term.input", { data: "x" }).catch(() => {})
    }
    expect(hellos()).toBe(1)
  })

  test("a quiet socket that still answers is kept and probed rarely", async () => {
    const client = await connected()
    let asked = hellos()
    for (let i = 0; i < 300; i++) {
      advance(1000)
      if (hellos() === asked) continue
      asked = hellos()
      FakeSocket.all[0].answerHello()
      await Promise.resolve()
    }
    expect(client.conn.get().state).toBe("open")
    expect(FakeSocket.all).toHaveLength(1)
    expect(hellos()).toBeLessThanOrEqual(1 + 300 / 30)
  })

  test("a hidden page is not probed for silence", async () => {
    await connected()
    ;(document as { visibilityState: string }).visibilityState = "hidden"
    advance(120_000)
    expect(hellos()).toBe(1)
  })
})

describe("a socket that never finishes connecting", () => {
  test("is dropped after 10s and retried", () => {
    const client = new BridgeClient("ws://x/ws", "t")
    client.start()
    advance(9999)
    expect(client.conn.get().state).toBe("connecting")
    advance(1)
    expect(client.conn.get().state).toBe("retrying")
    advance(500)
    expect(FakeSocket.all).toHaveLength(2)
  })
})

test("a request made before the first connection answers is sent once it does", async () => {
  const client = new BridgeClient("ws://x/ws", "t")
  client.start()
  void client.request("engines.list")
  const ws = FakeSocket.all[0]
  ws.open()
  ws.answerHello()
  await Promise.resolve()
  expect(ws.sent.map((s) => s.op)).toEqual(["hello", "engines.list"])
})

describe("task creation while disconnected", () => {
  test("waits for the socket and sends once it is back", async () => {
    const client = new BridgeClient("ws://x/ws", "t")
    client.start()
    const made = client.request<{ taskIds: string[] }>("task.spawn", { title: "x" })
    const early = client.request("repos.list")
    FakeSocket.all[0].onclose?.()
    await expect(early).rejects.toMatchObject({ code: "NOT_CONNECTED" })
    await expect(client.request("repos.list")).rejects.toMatchObject({ code: "NOT_CONNECTED" })
    advance(500)

    const ws = FakeSocket.all[1]
    ws.open()
    expect(ws.sent.map((s) => s.op)).toEqual(["hello"])
    ws.answerHello()
    await Promise.resolve()
    const spawn = ws.sent.find((s) => s.op === "task.spawn")
    expect(spawn).toBeDefined()
    ws.onmessage?.({ data: JSON.stringify({ id: spawn?.id, ok: true, result: { taskIds: ["a"] } }) })
    expect(await made).toEqual({ taskIds: ["a"] })
  })
})

describe("a phone coming back while an upload is still going out", () => {
  test("keeps the socket while the probe waits behind the upload", async () => {
    const client = await connected()
    const part = client.request("attachment.part", { data: "x".repeat(1_400_000) })
    wake()
    advance(10_000)
    expect(client.conn.get().state).toBe("open")
    FakeSocket.all[0].answerHello()
    const sent = FakeSocket.all[0].sent.find((s) => s.op === "attachment.part")
    FakeSocket.all[0].onmessage?.({ data: JSON.stringify({ id: sent?.id, ok: true, result: { upload: "u" } }) })
    expect(await part).toEqual({ upload: "u" })
  })

  test("still drops a dead socket once the upload had time to go out", async () => {
    const client = await connected()
    client.request("attachment.part", { data: "x".repeat(320_000) }).catch(() => {})
    wake()
    advance(8000 + 10_100)
    expect(client.conn.get().state).toBe("retrying")
  })
})

test("a message sent while reconnecting goes out once the socket is back", async () => {
  const client = await connected()
  dropAndWaitForRetry()
  const sent = client.request("tab.send", { taskId: "t", prompt: "hi" })
  const ws = FakeSocket.all.at(-1) as FakeSocket
  ws.open()
  ws.answerHello()
  await Promise.resolve()
  const req = ws.sent.find((s) => s.op === "tab.send")
  expect(req).toBeDefined()
  ws.onmessage?.({ data: JSON.stringify({ id: req?.id, ok: true, result: { delivered: true } }) })
  expect(await sent).toEqual({ delivered: true })
})

test("a picture whose upload was cut off by a dropped socket finishes after the reconnect", async () => {
  const client = await connected()
  const stored = storeAttachment(client, new File([new Uint8Array(PART_BYTES + 10)], "shot.png", { type: "image/png" }))
  const tick = () => new Promise((r) => setTimeout(r, 0))
  const part = async (ws: FakeSocket) => {
    for (;;) {
      const req = ws.sent.find((s) => s.op === "attachment.part")
      if (req) return req as { id: number; args: { upload?: string; offset: number } }
      await tick()
    }
  }
  const first = await part(FakeSocket.all[0])
  FakeSocket.all[0].sent = []
  FakeSocket.all[0].onmessage?.({ data: JSON.stringify({ id: first.id, ok: true, result: { upload: "u" } }) })
  await part(FakeSocket.all[0])
  dropAndWaitForRetry()
  const ws = FakeSocket.all.at(-1) as FakeSocket
  ws.open()
  ws.answerHello()
  const again = await part(ws)
  expect(again.args).toMatchObject({ upload: "u", offset: PART_BYTES })
  ws.onmessage?.({ data: JSON.stringify({ id: again.id, ok: true, result: { path: "/a/shot.png", kind: "image" } }) })
  expect(await stored).toEqual({ path: "/a/shot.png", kind: "image" })
})

describe("a message sent right before the phone puts the page away", () => {
  const hide = () => {
    ;(document as { visibilityState: string }).visibilityState = "hidden"
    wake("visibilitychange", "pagehide")
  }

  test("goes out over HTTP while the socket is down, and the replay carries the same key", async () => {
    const posts: { url: string; init: RequestInit }[] = []
    const savedFetch = globalThis.fetch
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      posts.push({ url, init })
      return new Response(JSON.stringify({ ok: true, result: { delivered: true } }))
    }) as typeof fetch
    try {
      const client = await connected()
      dropAndWaitForRetry()
      const sent = client.request("tab.send", { taskId: "t", prompt: "hi" })
      hide()
      wake("pagehide")
      expect(posts).toHaveLength(1)
      expect(posts[0].url).toBe("/send")
      expect(posts[0].init.keepalive).toBe(true)
      const body = JSON.parse(String(posts[0].init.body))
      expect(body).toMatchObject({ taskId: "t", prompt: "hi" })
      expect(await sent).toEqual({ delivered: true })

      const ws = FakeSocket.all.at(-1) as FakeSocket
      ws.open()
      ws.answerHello()
      await Promise.resolve()
      expect(ws.sent.filter((s) => s.op === "tab.send")).toHaveLength(0)
    } finally {
      globalThis.fetch = savedFetch
    }
  })

  test("one already written to a socket that then dies is sent again, not failed", async () => {
    const client = await connected()
    const sent = client.request("tab.send", { taskId: "t", prompt: "hi" })
    const first = FakeSocket.all[0].sent.find((s) => s.op === "tab.send") as { args: { once: string } }
    dropAndWaitForRetry()
    const ws = FakeSocket.all.at(-1) as FakeSocket
    ws.open()
    ws.answerHello()
    await Promise.resolve()
    const again = ws.sent.find((s) => s.op === "tab.send") as { id: number; args: { once: string } }
    expect(again.args.once).toBe(first.args.once)
    ws.onmessage?.({ data: JSON.stringify({ id: again.id, ok: true, result: { delivered: true } }) })
    expect(await sent).toEqual({ delivered: true })
  })
})

test("a group message sent or written while the socket drops goes out once it is back, with one key", async () => {
  const client = await connected()
  const written = client.request("bots.groupSend", { id: "g", text: "hi" })
  const first = FakeSocket.all[0].sent.find((s) => s.op === "bots.groupSend") as { args: { once: string } }
  dropAndWaitForRetry()
  const queued = client.request("bots.groupSend", { id: "g", text: "later" })
  const ws = FakeSocket.all.at(-1) as FakeSocket
  ws.open()
  ws.answerHello()
  await Promise.resolve()
  const sent = ws.sent.filter((s) => s.op === "bots.groupSend") as { id: number; args: { once: string } }[]
  expect(sent).toHaveLength(2)
  expect(sent.map((s) => s.args.once)).toContain(first.args.once)
  for (const s of sent) ws.onmessage?.({ data: JSON.stringify({ id: s.id, ok: true, result: { seq: s.id } }) })
  expect(await written).toBeDefined()
  expect(await queued).toBeDefined()
})

test("a visible phone recovers a missing send acknowledgement with the original delivery key", async () => {
  const savedFetch = globalThis.fetch
  const posts: unknown[] = []
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    posts.push(JSON.parse(String(init.body)))
    return Response.json({ ok: true, result: { delivered: true } })
  }) as typeof fetch
  try {
    const client = await connected()
    const ws = FakeSocket.all[0]
    push(ws)
    const sent = client.request("tab.send", { taskId: "t", prompt: "hi" })
    const first = ws.sent.find((s) => s.op === "tab.send")
    expect(posts).toHaveLength(0)
    advance(2000)
    expect(posts).toEqual([first?.args])
    expect(await sent).toEqual({ delivered: true })
    dropAndWaitForRetry()
    const next = FakeSocket.all.at(-1) as FakeSocket
    next.open()
    next.answerHello()
    await Promise.resolve()
    expect(next.sent.some((s) => s.op === "tab.send")).toBe(false)
  } finally {
    globalThis.fetch = savedFetch
  }
})

test("an unanswered send is not repeated on its own once the other side has forgotten its key", async () => {
  for (const op of ["tab.send", "bots.groupSend"]) {
    FakeSocket.all = []
    const client = await connected()
    const sent = client.request(op, { taskId: "t", prompt: "hi" }).catch((err) => err.code)
    now += 11 * 60_000
    dropAndWaitForRetry()
    const ws = FakeSocket.all.at(-1) as FakeSocket
    ws.open()
    ws.answerHello()
    expect(await sent).toBe("UNCONFIRMED")
    expect(ws.sent.some((s) => s.op === op)).toBe(false)
  }
})
