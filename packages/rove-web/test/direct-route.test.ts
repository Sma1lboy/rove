import { describe, expect, test } from "bun:test"
import { type Site, siteOf } from "@sma1lboy/rove-core/lib/pure/preview/lan-address.ts"
import type { BridgeClient } from "../src/bridge.ts"
import {
  clearProxyTestState,
  proxyGrantEpoch,
  readyProxyGrant,
  requestProxyGrant,
  watchProxyReconnect,
} from "../src/browser/local-proxy-client.ts"
import { DirectSocket } from "../src/relay/direct/direct-socket.ts"
import { alreadyNear } from "../src/relay/direct/find-direct.ts"
import { DirectRoute, wentSlow, worthIt } from "../src/relay/direct/follow.ts"
import type { ReadyLine } from "../src/relay/direct/ready-line.ts"
import { FakeSocket, advance, clockJumps, connected, fakePage } from "./fixtures/fake-bridge-socket.ts"

fakePage()

const hello = { protocol: 1, roveVersion: "1", host: "mac" }
const line = (early: string[] = []): ReadyLine & { ws: FakeSocket } => {
  const ws = new FakeSocket()
  ws.readyState = FakeSocket.OPEN
  return { ws, hello, early, direct: true, ms: 2 } as never
}
const reply = (ws: FakeSocket, op: string, result: unknown = {}) => {
  const req = ws.sent.filter((s) => s.op === op).at(-1)
  ws.onmessage?.({ data: JSON.stringify({ id: req?.id, ok: true, result }) })
}

describe("changing roads", () => {
  test("waits until nothing is on its way, then carries on over the new one without a break", async () => {
    const client = await connected()
    const states: string[] = []
    client.conn.subscribe(() => states.push(client.conn.get().state))
    let hooks = 0
    client.onOpen(() => hooks++)
    const seen: unknown[] = []
    client.on("notice", (data) => seen.push(data))
    const next = line([JSON.stringify({ event: "notice", data: "while waiting" })])

    const read = client.request("task.tabs")
    expect(client.moveTo(next)).toBe(false)
    reply(FakeSocket.all[0], "task.tabs", { tabs: [] })
    FakeSocket.all[0].answerHello()
    expect(await read).toEqual({ tabs: [] })
    await Promise.resolve()

    expect(client.moveTo(next)).toBe(true)
    expect(client.conn.get()).toMatchObject({ state: "open", direct: true })
    expect(new Set(states)).toEqual(new Set(["open"]))
    expect(hooks).toBe(2)
    expect(seen).toEqual(["while waiting"])
    expect(FakeSocket.all[0].onmessage).toBeNull()
    void client.request("task.tabs").catch(() => {})
    expect(next.ws.sent.map((s) => s.op)).toEqual(["task.tabs"])
  })

  test("what both lines brought happens once: an agent's page does not open again over where the person went", async () => {
    const client = await connected()
    const seen: unknown[] = []
    client.on("panel", (data) => seen.push(data))
    const [both, late] = [1, 2].map((at) => JSON.stringify({ event: "panel", data: { taskId: "T1", at } })) as [
      string,
      string,
    ]
    FakeSocket.all[0].onmessage?.({ data: both })
    expect(client.moveTo(line([both, late]))).toBe(true)
    expect(seen).toEqual([
      { taskId: "T1", at: 1 },
      { taskId: "T1", at: 2 },
    ])
  })

  test("changing to another line asks for the open pages again there, and leaves them on screen", async () => {
    clearProxyTestState()
    const client = await connected()
    watchProxyReconnect(client)
    const site = siteOf("http://localhost:3430/") as Site
    const first = requestProxyGrant(client, site, false)
    const granted = { port: 3430, origin: "https://preview-3430.example.com", ticket: "t", asked: 0 }
    const asked = (ws: FakeSocket) => ws.sent.filter((s) => s.op === "browser.proxyGrant")
    const [before] = asked(FakeSocket.all[0])
    FakeSocket.all[0].onmessage?.({ data: JSON.stringify({ id: before?.id, ok: true, result: granted }) })
    FakeSocket.all[0].answerHello()
    const grant = await first
    const epoch = proxyGrantEpoch.get()

    const next = line()
    expect(client.moveTo(next)).toBe(true)
    expect(asked(next.ws).map((s) => s.args)).toEqual([before?.args])
    expect(readyProxyGrant(site)).toBe(grant)
    expect(proxyGrantEpoch.get()).toBe(epoch)
  })

  test("a message sent as the direct line dies goes out again on the address, marked as the same one", async () => {
    const client = await connected()
    const direct = line()
    client.moveTo(direct)
    const sent = client.request("tab.send", { taskId: "T1", tabId: "tab-1", text: "hi" })
    const first = direct.ws.sent.find((s) => s.op === "tab.send")
    direct.ws.onclose?.()
    expect(client.conn.get().state).toBe("retrying")
    advance(500)
    const back = FakeSocket.all.at(-1) as FakeSocket
    back.open()
    back.answerHello()
    await Promise.resolve()
    await Promise.resolve()
    const again = back.sent.filter((s) => s.op === "tab.send")
    expect(again).toHaveLength(1)
    expect((again[0].args as { once: string }).once).toBe((first?.args as { once: string }).once)
    expect(client.conn.get().direct).toBeUndefined()
    reply(back, "tab.send", { sent: true })
    expect(await sent).toEqual({ sent: true })
  })

  test("never moves while a message waits for its answer", async () => {
    const client = await connected()
    void client.request("tab.send", { taskId: "T1", tabId: "tab-1", text: "hi" })
    expect(client.moveTo(line())).toBe(false)
  })
})

describe("whether to go direct", () => {
  test("only for a clear gain", () => {
    expect(worthIt(3, 60)).toBe(true)
    expect(worthIt(50, 60)).toBe(false)
    expect(worthIt(90, 60)).toBe(false)
    expect(worthIt(1, 4)).toBe(false)
    expect(wentSlow(80, 60)).toBe(true)
    expect(wentSlow(40, 60)).toBe(false)
  })

  test("not from a page that was opened nearby", () => {
    for (const host of ["localhost", "127.0.0.1", "192.168.1.5", "10.0.0.2", "172.20.1.1", "100.100.1.2", "[::1]"])
      expect(alreadyNear(host)).toBe(true)
    for (const host of ["mac.local", "mac", "mac.tail1234.ts.net", "[fd7a:115c:a1e0::1]"])
      expect(alreadyNear(host)).toBe(true)
    for (const host of ["rove.example.com", "172.32.0.1", "100.128.0.1", "8.8.8.8", "[2606:4700::1]"])
      expect(alreadyNear(host)).toBe(false)
  })

  test("a search that finds nothing is not repeated until the network changes", async () => {
    const client = await connected()
    Object.assign(client, { request: async () => hello })
    let searches = 0
    const route = new DirectRoute(client as BridgeClient, {
      wanted: () => true,
      find: async () => {
        searches++
        return null
      },
      domain: () => new FakeSocket() as never,
    })
    await route.look()
    await route.look()
    advance(9000)
    await route.networkChanged()
    expect(searches).toBe(1)
    advance(2000)
    await route.networkChanged()
    expect(searches).toBe(2)
  })
})

describe("the direct line itself", () => {
  const pair = () => {
    const dc = { bufferedAmount: 0, send: () => {}, onopen: () => {}, onmessage: (_: { data: string }) => {} }
    const pc = {
      connectionState: "connected",
      closed: false,
      close: () => {
        pc.closed = true
      },
    }
    const socket = new DirectSocket(pc as unknown as RTCPeerConnection, dc as unknown as RTCDataChannel)
    const codes: number[] = []
    socket.onclose = ({ code }) => codes.push(code)
    dc.onopen()
    return { dc, pc, socket, codes }
  }

  test("is given up a few seconds after the other end goes quiet", () => {
    const { pc, codes } = pair()
    for (let i = 0; i < 3; i++) advance(1000)
    expect(codes).toEqual([])
    advance(1000)
    expect(codes).toEqual([1006])
    expect(pc.closed).toBe(true)
  })

  test("is kept while answers come, and right after the page slept", () => {
    const { dc, codes } = pair()
    for (let i = 0; i < 20; i++) {
      dc.onmessage({ data: "!" })
      advance(1000)
    }
    clockJumps(60_000)
    advance(0)
    advance(1000)
    expect(codes).toEqual([])
  })

  test("is given up within a second when the network changed under it", () => {
    const { dc, socket, codes } = pair()
    socket.checkNow()
    dc.onmessage({ data: "!" })
    advance(900)
    expect(codes).toEqual([])
    socket.checkNow()
    advance(800)
    expect(codes).toEqual([1006])
  })

  test("passes on that this device was signed out", () => {
    const { dc, codes } = pair()
    dc.onmessage({ data: "x4401" })
    expect(codes).toEqual([4401])
  })
})
