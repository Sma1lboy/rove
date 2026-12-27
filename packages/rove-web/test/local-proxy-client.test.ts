import { afterEach, describe, expect, test } from "bun:test"
import type { BridgeClient, ConnView } from "../src/bridge.ts"
import {
  buildProxyFrameUrl,
  cachedProxyGrant,
  clearProxyTestState,
  proxyGrantEpoch,
  readyProxyGrant,
  requestProxyGrant,
  resetProxyMemoryForTest,
  watchProxyReconnect,
} from "../src/browser/local-proxy-client.ts"
import {
  approveProxyPort,
  isProxyPortApproved,
  listApprovedProxyPorts,
  revokeApprovedProxyPort,
} from "../src/browser/preview/approved-ports.ts"
import { type PortView, troubleOf } from "../src/browser/preview/use-port-state.ts"
import { MAX_RELAY_PROXY_BODY_BYTES, type Tunnel, relayTransport } from "../src/relay/relay-adapters.ts"
import { createStore } from "../src/store.ts"

const storageBacking = new Map<string, string>()
const fakeStorage = {
  getItem: (k: string) => storageBacking.get(k) ?? null,
  setItem: (k: string, v: string) => {
    storageBacking.set(k, v)
  },
  removeItem: (k: string) => {
    storageBacking.delete(k)
  },
}
;(globalThis as { localStorage?: unknown }).localStorage = fakeStorage

afterEach(() => {
  clearProxyTestState()
  storageBacking.clear()
})

describe("local-proxy-client helpers", () => {
  test("persists approved ports per host across reloads and supports revoke", () => {
    expect(isProxyPortApproved(3430, "mac-home")).toBe(false)
    approveProxyPort(3430, "mac-home")
    approveProxyPort(5173, "mac-home")
    expect(isProxyPortApproved(3430, "mac-home")).toBe(true)
    expect(isProxyPortApproved(3430, "mac-other")).toBe(false)
    expect(listApprovedProxyPorts("mac-home")).toEqual([3430, 5173])

    resetProxyMemoryForTest()
    expect(isProxyPortApproved(3430, "mac-home")).toBe(true)
    expect(isProxyPortApproved(5173, "mac-home")).toBe(true)

    revokeApprovedProxyPort(3430, "mac-home")
    resetProxyMemoryForTest()
    expect(isProxyPortApproved(3430, "mac-home")).toBe(false)
    expect(isProxyPortApproved(5173, "mac-home")).toBe(true)

    expect(
      buildProxyFrameUrl({ basePath: "/__port/abc1234567890def/" }, "http://localhost:3430/sessions/1?view=log#tail"),
    ).toBe("/__port/abc1234567890def/sessions/1?view=log#tail")
  })

  test("a port on another computer is asked for, remembered and approved apart from the same port here", async () => {
    const home = { taskId: "T", machine: "deck", label: "Steam Deck" }
    const asked: object[] = []
    const client = {
      request: async (_op: string, args: object) => {
        asked.push(args)
        return { port: 5173, origin: `http://mac.local:${27800 + asked.length}`, ticket: "t", asked: 0 }
      },
    } as unknown as BridgeClient
    const here = await requestProxyGrant(client, 5173, false)
    const there = await requestProxyGrant(client, 5173, false, { home })
    expect(asked).toEqual([
      { port: 5173, own: true },
      { port: 5173, own: true, taskId: "T", machine: "deck" },
    ])
    expect(readyProxyGrant(5173)).toBe(here)
    expect(readyProxyGrant(5173, home)).toBe(there)

    approveProxyPort(5173, "mac")
    expect(isProxyPortApproved(5173, "mac", "deck")).toBe(false)
    approveProxyPort(5173, "mac", "deck")
    resetProxyMemoryForTest()
    expect(isProxyPortApproved(5173, "mac", "deck")).toBe(true)
    expect(isProxyPortApproved(5173, "mac", "gpu")).toBe(false)
  })

  test("a lost page stays under a note, and gives way to the message once a load of it failed", () => {
    const at = (state: PortView["state"], missed: number): PortView => ({ state, missed, seen: `${state} ${missed}` })
    expect(troubleOf(null, null)).toBeNull()
    expect(troubleOf(at("open", 2), 2)).toBeNull()
    expect(troubleOf(at("closed", 0), null)).toEqual({ state: "closed", covers: true })
    expect(troubleOf(at("away", 2), 2)).toEqual({ state: "away", covers: false })
    expect(troubleOf(at("away", 3), 2)).toEqual({ state: "away", covers: true })
  })

  test("a preview on its own origin needs no service worker and keeps its address across a reconnect", async () => {
    let asked = 0
    const client = {
      request: async (_op: string, args: { port: number; own: boolean }) => {
        expect(args).toEqual({ port: 3430, own: true })
        return { port: 3430, origin: "http://mac.local:27800", ticket: `t${++asked}`, asked }
      },
    } as unknown as BridgeClient
    const first = await requestProxyGrant(client, 3430, false)
    expect(readyProxyGrant(3430)).toBe(first)
    const next = await requestProxyGrant(client, 3430, false, { refresh: true })
    const at = (grant: typeof first) => buildProxyFrameUrl(grant, "http://localhost:3430/a?b=1#c")
    expect(at(first)).toBe("http://mac.local:27800/a?b=1#c")
    expect(at(next)).toBe(at(first))
  })

  test("watchProxyReconnect preserves cached grants while open and invalidates only after an actual reconnect", async () => {
    const conn = createStore<ConnView>({ state: "open", hello: null, failures: 0 })
    let grantSeq = 0
    const client = {
      conn,
      request: async () => ({
        grant: `grant_${++grantSeq}_1234567890`,
        port: 3430,
        basePath: `/__port/grant_${grantSeq}_1234567890/`,
      }),
    } as unknown as BridgeClient

    watchProxyReconnect(client)
    const first = await requestProxyGrant(client, 3430, false)
    expect(cachedProxyGrant(3430)).toBe(first)
    const epochBefore = proxyGrantEpoch.get()

    watchProxyReconnect(client)
    expect(cachedProxyGrant(3430)).toBe(first)
    expect(proxyGrantEpoch.get()).toBe(epochBefore)

    conn.set({ state: "retrying", hello: null, failures: 1 })
    conn.set({ state: "open", hello: null, failures: 0 })
    expect(cachedProxyGrant(3430)).toBeUndefined()
    expect(proxyGrantEpoch.get()).toBe(epochBefore + 1)
  })

  test("relayTransport.fetchStream streams chunks and caps oversized bodies at 413 without hitting the tunnel", async () => {
    let tunnelCalls = 0
    const fakeTunnel: Tunnel = {
      state: "ready",
      connect: async () => {},
      fetch: async (_path, init) => {
        tunnelCalls += 1
        init?.onHeaders?.(200, { "content-type": "text/event-stream" })
        init?.onChunk?.(new TextEncoder().encode("data: hi\n\n"))
        return {
          status: 200,
          headers: { "content-type": "text/event-stream" },
          text: () => "data: hi\n\n",
          json: () => ({}),
          bytes: () => new TextEncoder().encode("data: hi\n\n"),
        } as unknown as Awaited<ReturnType<Tunnel["fetch"]>>
      },
      lastFrameAt: 0,
      close: () => {},
      openSocket: async () => ({}) as unknown as Awaited<ReturnType<Tunnel["openSocket"]>>,
    }
    const transport = relayTransport(fakeTunnel)
    const seen: string[] = []
    let status = 0
    await transport.fetchStream?.("/__port/grant123456789012/events", {
      onHeaders: (s) => {
        status = s
      },
      onChunk: (c) => seen.push(new TextDecoder().decode(c)),
    })
    expect(status).toBe(200)
    expect(seen).toEqual(["data: hi\n\n"])
    expect(tunnelCalls).toBe(1)

    let bigStatus = 0
    await transport.fetchStream?.("/__port/grant123456789012/upload", {
      method: "POST",
      body: new Uint8Array(MAX_RELAY_PROXY_BODY_BYTES + 1),
      onHeaders: (s) => {
        bigStatus = s
      },
    })
    expect(bigStatus).toBe(413)
    expect(tunnelCalls).toBe(1)
  })
})
