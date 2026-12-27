import { afterEach, describe, expect, test } from "bun:test"
import { rmSync } from "node:fs"
import { type Server, type Socket, createServer, connect as dial } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { PortFailure, forwardLoopback } from "@sma1lboy/rove-core/machines/port-forward.ts"
import type { MachineEntry } from "@sma1lboy/rove-core/machines/registry.ts"
import { LocalPortProxy } from "../src/transport/local-proxy.ts"
import { FarPorts, type PortView } from "../src/transport/preview/far-ports.ts"
import { placeLabel, placeOfLabel, placeOn, portAt } from "../src/transport/preview/place.ts"
import { AUTH, connect, start, stopServers } from "./server-harness.ts"

const DECK: MachineEntry = { alias: "deck", host: "deck.example", auth: { kind: "key" } }
const GPU: MachineEntry = { alias: "gpu", host: "gpu.example", auth: { kind: "key" } }
const PAIRED: MachineEntry = {
  ...GPU,
  alias: "paired",
  relay: { id: "r1", server: "https://relay.example", hostName: "p" },
}

const cleanup: Array<() => void> = []
afterEach(() => {
  for (const fn of cleanup.splice(0)) fn()
  stopServers()
})

function site(name: string, port = 0) {
  const server = Bun.serve({
    port,
    hostname: "127.0.0.1",
    fetch(req, srv) {
      const { pathname } = new URL(req.url)
      if (pathname === "/ws" && srv.upgrade(req)) return undefined
      if (pathname === "/login") return new Response("in", { headers: { "Set-Cookie": `who=${name}; Path=/` } })
      if (pathname === "/cookie") return new Response(req.headers.get("cookie") ?? "none")
      if (pathname === "/events")
        return new Response(`data: ${name}\n\n`, { headers: { "Content-Type": "text/event-stream" } })
      return new Response(`${name} ${req.headers.get("host")}`)
    },
    websocket: { message: (ws, said) => void ws.send(`${name}:${said}`) },
  })
  cleanup.push(() => void server.stop(true))
  return { port: server.port as number, stop: () => server.stop(true) }
}

class Machines {
  readonly at = new Map<string, number>()
  readonly down = new Map<string, PortFailure>()
  private readonly conns = new Set<Socket>()
  private n = 0

  readonly forward: typeof forwardLoopback = async (alias, _port, address) => {
    const path = join(tmpdir(), `rove-far-${process.pid}-${++this.n}.sock`)
    let failure: PortFailure | null = null
    const server: Server = createServer((conn) => {
      this.conns.add(conn)
      conn.on("error", () => {})
      const to = this.at.get(alias)
      const why = this.down.get(alias) ?? (to === undefined || address === "::1" ? "closed" : null)
      if (why || to === undefined) {
        failure = why
        return void conn.destroy()
      }
      const up = dial(to, "127.0.0.1")
      up.on("connect", () => {
        failure = null
      })
      up.on("error", () => {
        failure = "closed"
        conn.destroy()
      })
      up.on("close", () => conn.destroy())
      conn.on("close", () => up.destroy())
      conn.pipe(up).pipe(conn)
    })
    await new Promise<void>((ready) => server.listen(path, ready))
    cleanup.push(() => {
      server.close()
      rmSync(path, { force: true })
    })
    return { path, failure: () => failure, drop: () => this.cut() }
  }

  cut(): void {
    for (const conn of this.conns) conn.destroy()
    this.conns.clear()
  }
}

const PORT = 5173
const HOMES: Record<string, MachineEntry | null> = { D: DECK, G: GPU, P: PAIRED, HERE: null }

async function rove() {
  const machines = new Machines()
  const far = new FarPorts({
    homeOf: (taskId) => HOMES[taskId] ?? null,
    machines: () => [DECK, GPU, PAIRED],
    online: () => true,
    onMachines: () => {},
    forward: machines.forward,
    lookAgainMs: 20,
    watchMs: 5_000,
  })
  const first = 20_000 + Math.floor(Math.random() * 20_000)
  const localProxy = new LocalPortProxy({ far, preview: { portRange: { first, last: first + 40 } } })
  const bridge = start({ localProxy })
  const page = bridge.url.replace("ws:", "http:").replace(/\/$/, "")
  const { ws, call } = await connect(bridge.url, { ...AUTH, Origin: page })
  cleanup.push(() => ws.close())
  const on = (taskId: string, port = PORT) => ({ port, taskId, machine: HOMES[taskId]?.alias })
  const enter = async (taskId: string, port = PORT) => {
    const reply = await call("browser.proxyGrant", { ...on(taskId, port), own: true })
    if (!reply.ok) throw new Error(reply.error?.code)
    const { origin, ticket } = reply.result as { origin: string; ticket: string }
    const opened = await fetch(`${origin}/__rove/open`, { method: "POST", body: ticket, headers: { Origin: origin } })
    const pass = opened.headers.getSetCookie()[0]?.split(";")[0] ?? ""
    const get = (path: string, headers: Record<string, string> = {}) =>
      fetch(`${origin}${path}`, { headers: { Cookie: pass, Referer: `${origin}/`, ...headers } })
    return { origin, pass, get }
  }
  const state = async (taskId: string, seen?: string) =>
    (await call("browser.portState", { ...on(taskId), ...(seen ? { seen } : {}) })).result as PortView
  return { machines, far, call, enter, state, on }
}

describe("a place is a port on one computer", () => {
  test("a port here keeps its number and its name; the same port elsewhere has others", () => {
    expect(placeOn(null, PORT)).toBe(PORT)
    expect(placeLabel(PORT)).toBe("5173")
    const [deck, gpu] = [placeOn(DECK, PORT), placeOn(GPU, PORT)]
    expect(new Set([PORT, deck, gpu]).size).toBe(3)
    for (const place of [PORT, deck, gpu]) {
      expect(Number.isSafeInteger(place)).toBe(true)
      expect(portAt(place)).toBe(PORT)
      expect(placeLabel(place)).toMatch(/^[a-z0-9-]{1,40}$/)
      expect(placeOfLabel(placeLabel(place))).toBe(place)
    }
    for (const label of ["0", "65536", "5173-", "5173-0", "5173-zzzzzzzzz", "x"]) expect(placeOfLabel(label)).toBeNull()
  })
})

describe("a page on another computer", () => {
  test("comes from the computer of its session, with an address, cookies and sockets of its own", async () => {
    const { machines, enter } = await rove()
    const [deck, gpu] = [site("deck"), site("gpu")]
    machines.at.set("deck", deck.port)
    machines.at.set("gpu", gpu.port)
    const [onDeck, onGpu] = [await enter("D"), await enter("G")]
    expect(onDeck.origin).not.toBe(onGpu.origin)
    expect(await (await onDeck.get("/")).text()).toBe("deck localhost:5173")
    expect(await (await onGpu.get("/")).text()).toBe("gpu localhost:5173")
    await onDeck.get("/login")
    expect(await (await onDeck.get("/cookie")).text()).toBe("who=deck")
    expect(await (await onGpu.get("/cookie")).text()).toBe("none")
    expect((await onGpu.get("/", { Cookie: onDeck.pass })).status).toBe(401)
    const heard = await new Promise((resolve) => {
      const ws = new WebSocket(`${onDeck.origin.replace("http", "ws")}/ws`, {
        headers: { Cookie: onDeck.pass, Origin: onDeck.origin },
      } as unknown as string[])
      ws.onopen = () => ws.send("hi")
      ws.onmessage = (e) => resolve(e.data)
      ws.onerror = () => resolve("refused")
    })
    expect(heard).toBe("deck:hi")
  })

  test("a session here still gets the port here", async () => {
    const { machines, enter } = await rove()
    machines.at.set("deck", site("deck").port)
    const here = site("here")
    expect(await (await (await enter("HERE", here.port)).get("/")).text()).toBe(`here localhost:${here.port}`)
  })

  test("the page cannot name another computer than the session's, and a paired one says it is not there yet", async () => {
    const { call, on } = await rove()
    const code = async (args: object) => (await call("browser.proxyGrant", { ...args, own: true })).error?.code
    expect(await code({ ...on("D"), machine: "gpu" })).toBe("MACHINE_UNREACHABLE")
    expect(await code({ ...on("HERE"), machine: "gpu" })).toBe("MACHINE_UNREACHABLE")
    expect(await code({ ...on("D"), machine: undefined })).toBe("MACHINE_UNREACHABLE")
    expect(await code(on("P"))).toBe("PORT_UNSUPPORTED")
  })
})

describe("when the page stops answering", () => {
  test("a stopped server and a lost computer are told apart, and the return of each is told by itself", async () => {
    const { machines, enter, state } = await rove()
    const page = await enter("D")
    const closed = await state("D")
    expect(closed.state).toBe("closed")
    const { port } = site("deck")
    machines.at.set("deck", port)
    const open = await state("D", closed.seen)
    expect(open.state).toBe("open")

    const next = state("D", open.seen)
    machines.down.set("deck", "away")
    machines.cut()
    expect((await page.get("/", { Accept: "text/html" })).status).toBe(502)
    const away = await next
    expect(away.state).toBe("away")
    const lost = await state("D")
    expect(lost.missed).toBeGreaterThan(open.missed)
    machines.down.delete("deck")
    expect((await state("D", lost.seen)).state).toBe("open")
  })

  test("an event stream waits for the computer instead of ending for good", async () => {
    const { machines, enter } = await rove()
    machines.down.set("deck", "away")
    const page = await enter("D")
    const events = page.get("/events", { Accept: "text/event-stream" })
    await Bun.sleep(100)
    machines.at.set("deck", site("deck").port)
    machines.down.delete("deck")
    expect(await (await events).text()).toContain("data: deck")
  })

  test("two hundred requests at once all arrive", async () => {
    const { machines, enter } = await rove()
    machines.at.set("deck", site("deck").port)
    const page = await enter("D")
    const got = await Promise.all(Array.from({ length: 200 }, (_, i) => page.get(`/f${i}`).then((r) => r.status)))
    expect(got.filter((status) => status === 200)).toHaveLength(200)
  })
})
