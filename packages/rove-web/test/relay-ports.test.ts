import { afterEach, expect, test } from "bun:test"
import { type Site, siteOf } from "@sma1lboy/rove-core/lib/pure/preview/lan-address.ts"
import type { BridgeClient } from "../src/bridge.ts"
import {
  cachedProxyGrant,
  canUseLocalProxy,
  clearProxyTestState,
  ensureProxyWorker,
  requestProxyGrant,
} from "../src/browser/local-proxy-client.ts"

const before = new Map<string, PropertyDescriptor | undefined>()
function put(on: object, name: string, value: unknown): void {
  if (!before.has(name)) before.set(name, Object.getOwnPropertyDescriptor(on, name))
  Object.defineProperty(on, name, { value, configurable: true, writable: true })
}
const homes: Record<string, object> = { serviceWorker: navigator }

afterEach(() => {
  clearProxyTestState()
  for (const [name, was] of before) {
    const on = homes[name] ?? globalThis
    if (was) Object.defineProperty(on, name, was)
    else Reflect.deleteProperty(on, name)
  }
  before.clear()
})

function worker(): EventTarget {
  const active = {
    postMessage: (_: unknown, [port]: MessagePort[]) => port?.postMessage({ ok: true }),
  }
  const registration = { active }
  return Object.assign(new EventTarget(), {
    controller: active,
    ready: Promise.resolve(registration),
    register: async () => registration,
  })
}

const client = {
  request: async () => ({ grant: "g".repeat(32), port: 5173, basePath: `/__port/${"g".repeat(32)}/` }),
} as unknown as BridgeClient

test("over the relay a browser opens no port at Rove's own address and carries none for an old one", async () => {
  const fetched: string[] = []
  const workers = worker()
  put(navigator, "serviceWorker", workers)
  put(
    globalThis,
    "window",
    Object.assign(new EventTarget(), { setTimeout, clearTimeout, location: { origin: "https://relay.test" } }),
  )
  put(globalThis, "__roveRelay", { fetch: async (path: string) => fetched.push(path) })
  expect(canUseLocalProxy(true)).toBe(false)
  expect(canUseLocalProxy(true, true)).toBe(true)
  expect(canUseLocalProxy(false)).toBe(true)
  await expect(requestProxyGrant(client, siteOf("http://localhost:5173") as Site, true)).rejects.toThrow(
    "no preview address",
  )
  expect(cachedProxyGrant(siteOf("http://localhost:5173") as Site)).toBeUndefined()

  await ensureProxyWorker(true)
  const { port1, port2 } = new MessageChannel()
  const answer = new Promise((resolve) => {
    port1.onmessage = (event) => resolve(event.data)
  })
  const data = { type: "rove.proxyFetch", path: `/__port/${"g".repeat(32)}/` }
  workers.dispatchEvent(Object.assign(new Event("message"), { data, ports: [port2] }))
  expect(await answer).toMatchObject({ type: "error" })
  expect(fetched).toEqual([])
})

test("the iPhone app, which draws ports in a view of its own, still asks", async () => {
  put(navigator, "serviceWorker", worker())
  put(
    globalThis,
    "window",
    Object.assign(new EventTarget(), { setTimeout, clearTimeout, location: { origin: "https://relay.test" } }),
  )
  put(globalThis, "webkit", { messageHandlers: { port: { postMessage() {} } } })
  expect(canUseLocalProxy(true)).toBe(true)
  expect(await requestProxyGrant(client, siteOf("http://localhost:5173") as Site, true)).toMatchObject({ port: 5173 })
})
