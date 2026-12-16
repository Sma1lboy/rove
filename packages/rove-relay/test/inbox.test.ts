import { describe, expect, setSystemTime, test } from "bun:test"
import { type InboxEnv, InboxGuard, InboxRoom, inboxFetch } from "../src/inbox.ts"

Object.assign(globalThis, { WebSocketRequestResponsePair: class {} })

class FakeState {
  data = new Map<string, unknown>()
  sockets: { ws: FakeSocket; tags: string[] }[] = []
  storage = {
    get: async <T>(k: string) => this.data.get(k) as T | undefined,
    put: async (k: string, v: unknown) => void this.data.set(k, v),
  }
  getWebSockets(tag?: string) {
    return this.sockets.filter((s) => !tag || s.tags.includes(tag)).map((s) => s.ws)
  }
  setWebSocketAutoResponse() {}
  getWebSocketAutoResponseTimestamp(ws: FakeSocket) {
    return ws.heartbeatAt
  }
}

class FakeSocket {
  constructor(
    readonly room: () => InboxRoom,
    readonly status: number,
    readonly dead = false,
  ) {}
  frames: Record<string, unknown>[] = []
  send(data: string) {
    if (this.dead) throw new Error("socket closed")
    this.frames.push(JSON.parse(data))
    const { id } = JSON.parse(data)
    queueMicrotask(
      () => void this.room().webSocketMessage(this as never, JSON.stringify({ t: "ack", id, status: this.status })),
    )
  }
  close() {}
  heartbeatAt: Date | null = null
}

function relay() {
  const rooms = new Map<string, { room: InboxRoom; state: FakeState }>()
  const guards = new Map<string, InboxGuard>()
  const env = {} as InboxEnv
  const ns = (get: (name: string) => { fetch(r: Request): Promise<Response> }) => ({
    idFromName: (name: string) => name,
    get: (name: string) => ({
      fetch: (input: RequestInfo, init?: RequestInit) =>
        get(name).fetch(input instanceof Request ? input : new Request(input, init)),
    }),
  })
  const roomOf = (name: string) => {
    const state = new FakeState()
    const room = new InboxRoom(state as never, env)
    rooms.set(name, { room, state })
    return room
  }
  env.INBOX_ROOM = ns((n) => rooms.get(n)?.room ?? roomOf(n)) as never
  env.INBOX_GUARD = ns((n) => {
    const g = guards.get(n) ?? new InboxGuard(new FakeState() as never, env)
    guards.set(n, g)
    return g
  }) as never
  const online = (id: string, status: number, dead = false) => {
    roomOf(id)
    const entry = rooms.get(id)!
    entry.state.sockets.push({ ws: new FakeSocket(() => entry.room, status, dead), tags: ["agent"] })
  }
  const post = async (id: string, ip = "1.2.3.4") => {
    const res = (await inboxFetch(
      new Request(`https://relay/in/${id}`, {
        method: "POST",
        body: "ciphertext",
        headers: { "CF-Connecting-IP": ip },
      }),
      env,
    ))!
    return { status: res.status, body: await res.text() }
  }
  const beat = (id: string) => {
    const entry = rooms.get(id)!
    entry.state.sockets[0]!.ws.heartbeatAt = new Date()
  }
  const hook = async (id: string, key: string, body: Uint8Array | string, headers: Record<string, string> = {}) => {
    const res = await inboxFetch(
      new Request(`https://relay/in/${id}/h/${key}`, {
        method: "POST",
        body,
        headers: { "CF-Connecting-IP": "9.9.9.9", ...headers },
      }),
      env,
    )
    return res ? { status: res.status, body: await res.text() } : null
  }
  const frames = (id: string) => (rooms.get(id)?.state.sockets[0]?.ws as FakeSocket | undefined)?.frames ?? []
  return { online, post, beat, hook, frames }
}

describe("relay inbox", () => {
  test("an online inbox gets the body and the sender gets the bridge's answer", async () => {
    const r = relay()
    r.online("ok-inbox", 202)
    r.online("refusing", 429)
    expect((await r.post("ok-inbox")).status).toBe(202)
    expect((await r.post("refusing")).status).toBe(429)
  })

  test("an unknown id and an offline inbox answer the same", async () => {
    const r = relay()
    r.online("gone", 202, true)
    const unknown = await r.post("never-existed")
    expect(unknown.status).toBe(404)
    expect(await r.post("gone")).toEqual(unknown)
  })

  test("an IP that keeps failing is refused on every inbox, others are not", async () => {
    const r = relay()
    r.online("live", 202)
    for (let i = 0; i < 20; i++) expect((await r.post(`scan-${i}`)).status).toBe(404)
    expect((await r.post("live")).status).toBe(429)
    expect((await r.post("live", "5.6.7.8")).status).toBe(202)
  })

  test("a bridge whose heartbeats stop counts as offline until the next one", async () => {
    const r = relay()
    const start = Date.now()
    setSystemTime(start)
    r.online("quiet", 202)
    r.beat("quiet")
    setSystemTime(start + 91_000)
    expect((await r.post("quiet")).status).toBe(404)
    r.beat("quiet")
    expect((await r.post("quiet")).status).toBe(202)
    setSystemTime()
  })

  test("a bridge too old to send heartbeats stays online", async () => {
    const r = relay()
    const start = Date.now()
    setSystemTime(start)
    r.online("old-bridge", 202)
    setSystemTime(start + 3_600_000)
    expect((await r.post("old-bridge")).status).toBe(202)
    setSystemTime()
  })

  test("refused tokens count as failures too", async () => {
    const r = relay()
    r.online("strict", 401)
    for (let i = 0; i < 20; i++) await r.post("strict")
    expect((await r.post("strict")).body).toContain("back off")
  })

  test("a webhook link hands the bridge the raw body and only the allowlisted headers", async () => {
    const r = relay()
    const key = "k".repeat(43)
    r.online("hooked", 202)
    const body = new Uint8Array([0x7b, 0x22, 0xe6, 0x9e, 0x84, 0x22, 0x7d])
    const res = await r.hook("hooked", key, body, {
      "content-type": "application/json",
      "x-github-event": "push",
      "x-github-delivery": "d-1",
      "x-hub-signature-256": `sha256=${"a".repeat(64)}`,
      authorization: "Bearer not-forwarded",
      cookie: "c=not-forwarded",
    })
    expect(res).toEqual({ status: 202, body: "accepted\n" })
    const [frame] = r.frames("hooked")
    expect(frame).toMatchObject({
      t: "hook",
      k: key,
      h: { contentType: "application/json", event: "push", delivery: "d-1", signature: `sha256=${"a".repeat(64)}` },
    })
    expect(Object.keys((frame as { h: object }).h).sort()).toEqual(["contentType", "delivery", "event", "signature"])
    expect(Buffer.from((frame as { b: string }).b, "base64")).toEqual(Buffer.from(body))
    await r.post("hooked")
    expect(r.frames("hooked")[1]).toEqual({ t: "msg", id: expect.any(String), b: expect.any(String) })
  })

  test("a webhook link refuses long headers and bad keys, and passes the bridge's answer through", async () => {
    const r = relay()
    const key = "k".repeat(43)
    r.online("plain", 200)
    expect(await r.hook("plain", key, "{}", { "x-github-event": "x".repeat(300) })).toEqual({
      status: 400,
      body: "bad request\n",
    })
    expect(r.frames("plain")).toEqual([])
    expect(await r.hook("plain", "short", "{}")).toBeNull()
    expect(await r.hook("plain", key, "{}")).toEqual({ status: 200, body: "ok\n" })
    const stream = new ReadableStream({
      start(c) {
        for (let i = 0; i < 17; i++) c.enqueue(new Uint8Array(64 * 1024))
        c.close()
      },
    })
    expect(await r.hook("plain", key, stream as never)).toEqual({ status: 413, body: "too large\n" })
    expect(r.frames("plain")).toHaveLength(1)
    r.online("typed", 415)
    expect(await r.hook("typed", key, "a=1")).toEqual({ status: 415, body: "send application/json\n" })
  })
})
