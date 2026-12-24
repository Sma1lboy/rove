import { afterAll, beforeEach, expect, mock, test } from "bun:test"
import { FakeSocket, advance, connected, fakePage, wake } from "./fixtures/fake-bridge-socket.ts"

class TunnelSocket extends EventTarget {
  readonly url = "wss://relay.test/c/room/__alma_e2e__"
  onclose: (() => void) | null = null
  closed = 0
  constructor() {
    super()
    this.addEventListener("close", () => this.onclose?.())
  }
  send(_data: unknown) {}
  close() {
    this.closed++
  }
}

let lost = 0
let tunnel = new TunnelSocket()
Reflect.set(globalThis, "__roveRelay", { WebSocket: FakeSocket })
const direct = { ...(await import("../src/relay/relay-transport.ts")) }
const overRelay = "../src/relay/relay-transport.ts?silent-tunnel"
const relayed = { ...(await import(overRelay)) }
mock.module("../src/relay/relay-transport.ts", () => relayed)
const fresh = "../src/bridge.ts?silent-tunnel"
const { BridgeClient }: typeof import("../src/bridge.ts") = await import(fresh)
afterAll(() => {
  mock.module("../src/relay/relay-transport.ts", () => direct)
  Reflect.deleteProperty(globalThis, "__roveRelay")
})

fakePage()
beforeEach(() => {
  Reflect.set(globalThis, "WebSocket", Object.assign(TunnelSocket, { OPEN: 1 }))
  lost = 0
  tunnel = new TunnelSocket()
  tunnel.onclose = () => lost++
})

test("giving up on a socket ends the relay tunnel under it when that went silent", async () => {
  const client = await connected(BridgeClient)
  tunnel.send("frame")
  wake()
  advance(7900)
  expect(lost).toBe(0)
  advance(200)
  expect(client.conn.get().state).toBe("retrying")
  expect([lost, tunnel.closed]).toEqual([1, 1])
})

test("a tunnel that still brings frames stays, and so does one whose socket closed by itself", async () => {
  await connected(BridgeClient)
  tunnel.send("frame")
  wake()
  advance(7000)
  tunnel.dispatchEvent(new Event("message"))
  advance(1100)
  FakeSocket.all[0].onclose?.()
  expect([lost, tunnel.closed]).toEqual([0, 0])
})

test("a second tunnel that goes silent is ended too", async () => {
  await connected(BridgeClient)
  tunnel.send("frame")
  wake()
  advance(8000)
  expect(lost).toBe(1)
  const next = new TunnelSocket()
  next.onclose = () => lost++
  next.send("frame")
  advance(500)
  advance(10_000)
  expect([lost, next.closed]).toEqual([2, 1])
})
