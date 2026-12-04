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
  send(data: string) {
    if (this.dead) throw new Error("socket closed")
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
  return { online, post, beat }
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
})
