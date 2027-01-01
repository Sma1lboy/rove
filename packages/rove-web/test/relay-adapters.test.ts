import { describe, expect, spyOn, test } from "bun:test"
import { type Tunnel, relayTransport } from "../src/relay/relay-adapters.ts"

const TOKEN = "k".repeat(43)

function fakeTunnel() {
  const seen = { paths: [] as string[], connects: 0, heardAgo: 0, sent: [] as string[], fetches: [] as unknown[] }
  const sock = {
    onmessage: null as ((data: string | Uint8Array) => void) | null,
    onclose: null as (() => void) | null,
    send: (data: string) => void seen.sent.push(data),
    close: () => sock.onclose?.(),
  }
  let state: Tunnel["state"] = "error"
  const tunnel = {
    get state() {
      return state
    },
    get lastFrameAt() {
      return Date.now() - seen.heardAgo
    },
    close: () => {
      state = "closed"
    },
    connect: async () => {
      seen.connects++
      state = "ready"
    },
    openSocket: async (path: string) => {
      if (state !== "ready") throw new Error("Tunnel closed")
      seen.paths.push(path)
      return sock
    },
    fetch: async (path: string, init: unknown) => {
      seen.fetches.push({ path, init })
      const status = path === "/logout" ? 204 : 200
      const body = new TextEncoder().encode(JSON.stringify({ password: true }))
      return { status, headers: { "content-type": "application/json" }, bytes: () => body }
    },
  } as unknown as Tunnel
  return { tunnel, sock, seen }
}

describe("relay transport", () => {
  test("a socket reconnects the tunnel, moves the token to ?token=, and speaks WebSocket events", async () => {
    const { tunnel, sock, seen } = fakeTunnel()
    const ws = new (relayTransport(tunnel).WebSocket)("wss://relay.example/ws", ["rove.v1", `rove.bearer.${TOKEN}`])
    const events: string[] = []
    const opened = Promise.withResolvers<void>()
    const closed = Promise.withResolvers<void>()
    ws.onopen = () => opened.resolve()
    ws.onmessage = (ev) => events.push(`message ${ev.data}`)
    ws.onclose = () => {
      events.push("close")
      closed.resolve()
    }
    await opened.promise
    expect(seen.connects).toBe(1)
    expect(seen.paths).toEqual([`/ws?token=${TOKEN}`])
    expect(ws.readyState).toBe(WebSocket.OPEN)
    ws.send('{"id":1}')
    sock.onmessage?.('{"id":1,"ok":true}')
    sock.onclose?.()
    await closed.promise
    expect(seen.sent).toEqual(['{"id":1}'])
    expect(events).toEqual(['message {"id":1,"ok":true}', "close"])
  })

  for (const [heardAgo, connects] of [
    [8000, 2],
    [1000, 1],
  ])
    test(`a socket given up on ${heardAgo}ms after the tunnel's last frame leaves ${connects} tunnel(s) dialled`, async () => {
      const { tunnel, seen } = fakeTunnel()
      const { WebSocket } = relayTransport(tunnel)
      const open = () =>
        new Promise<InstanceType<typeof WebSocket>>((resolve) => {
          const ws = new WebSocket("wss://relay.example/ws", ["rove.v1"])
          ws.onopen = () => resolve(ws)
        })
      const first = await open()
      seen.heardAgo = heardAgo
      first.close()
      await open()
      expect(seen.connects).toBe(connects)
    })

  test("fetch answers with a real Response the login code can read", async () => {
    const { tunnel, seen } = fakeTunnel()
    const relay = relayTransport(tunnel)
    const res = await relay.fetch("/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    })
    expect(res.ok).toBe(true)
    expect(res.headers.get("content-type")).toBe("application/json")
    expect(await res.json()).toEqual({ password: true })
    expect(seen.fetches[0]).toEqual({
      path: "/login",
      init: { method: "POST", headers: { "content-type": "application/json" }, body: "{}" },
    })
    expect((await relay.fetch("/logout", { method: "POST" })).status).toBe(204)
  })

  async function openSocket() {
    const { tunnel, sock } = fakeTunnel()
    const relay = relayTransport(tunnel)
    const ws = new relay.WebSocket("wss://relay.example/ws", [])
    const got: string[] = []
    await new Promise<void>((resolve) => {
      ws.onopen = () => resolve()
    })
    ws.onmessage = (ev) => got.push(String(ev.data))
    ws.onclose = () => got.push("close")
    return { relay, sock, ws, got }
  }

  const handedOver = async (relay: ReturnType<typeof relayTransport>) => void (await relay.fetch("/session"))

  test("a reply decrypted while an event is being handled reaches the page after that event", async () => {
    const { relay, sock, got } = await openSocket()
    const field = new EventTarget()
    const during: string[][] = []
    field.addEventListener("input", () => sock.onmessage?.("list"))
    field.addEventListener("input", () => during.push([...got]))
    field.dispatchEvent(new Event("input"))
    let answered = false
    const reply = relay.fetch("/session").then(() => {
      answered = true
    })
    for (let i = 0; i < 50; i++) await Promise.resolve()
    expect(during).toEqual([[]])
    expect(got).toEqual([])
    expect(answered).toBe(false)
    await reply
    expect(got).toEqual(["list"])
    expect(answered).toBe(true)
  })

  test("messages that arrive together are handed over in order in one task, then the close", async () => {
    const { relay, sock, ws, got } = await openSocket()
    let inFirstTask = 0
    ws.onmessage = (ev) => {
      if (got.push(String(ev.data)) === 1)
        queueMicrotask(() => {
          inFirstTask = got.length
        })
    }
    for (let i = 0; i < 100; i++) sock.onmessage?.(String(i))
    sock.onclose?.()
    await handedOver(relay)
    expect(inFirstTask).toBe(101)
    expect(got).toEqual([...Array.from({ length: 100 }, (_, i) => String(i)), "close"])
  })

  test("a message whose handler throws does not take the following ones with it", async () => {
    const { relay, sock, ws, got } = await openSocket()
    const report = spyOn(globalThis, "reportError").mockImplementation(() => {})
    ws.onmessage = (ev) => {
      if (ev.data === "bad") throw new Error("handler broke")
      got.push(String(ev.data))
    }
    for (const data of ["first", "bad", "third"]) sock.onmessage?.(data)
    await handedOver(relay)
    expect(report).toHaveBeenCalledTimes(1)
    report.mockRestore()
    expect(got).toEqual(["first", "third"])
  })

  test("a socket the page let go of hands nothing over, and nothing reaches the next one", async () => {
    const { relay, sock, ws, got } = await openSocket()
    sock.onmessage?.("late")
    ws.onmessage = null
    ws.onclose = null
    ws.close()
    const next = new relay.WebSocket("wss://relay.example/ws", [])
    const nextGot: string[] = []
    next.onmessage = (ev) => nextGot.push(String(ev.data))
    await new Promise<void>((resolve) => {
      next.onopen = () => resolve()
    })
    expect(got).toEqual([])
    expect(nextGot).toEqual([])
  })
})
