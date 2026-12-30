import { afterEach, describe, expect, test } from "bun:test"
import { type Site, siteOf } from "@sma1lboy/rove-core/lib/pure/preview/lan-address.ts"
import type { BridgeClient, ConnView } from "../src/bridge.ts"
import {
  buildProxyFrameUrl,
  cachedProxyGrant,
  clearProxyTestState,
  proxyGrantEpoch,
  readyProxyGrant,
  requestProxyGrant,
  watchProxyReconnect,
} from "../src/browser/local-proxy-client.ts"
import { askedOf } from "../src/browser/preview/port-home.ts"
import { type PortView, troubleOf } from "../src/browser/preview/use-port-state.ts"
import { MAX_RELAY_PROXY_BODY_BYTES, type Tunnel, relayTransport } from "../src/relay/relay-adapters.ts"
import { createStore } from "../src/store.ts"

const at = (url: string) => siteOf(url) as Site
const [DEV, OTHER] = [at("http://localhost:5173/"), at("http://localhost:3430/")]

afterEach(() => {
  clearProxyTestState()
})

describe("local-proxy-client helpers", () => {
  test("a page keeps its path, query and hash behind a grant", () => {
    expect(
      buildProxyFrameUrl({ basePath: "/__port/abc1234567890def/" }, "http://localhost:3430/sessions/1?view=log#tail"),
    ).toBe("/__port/abc1234567890def/sessions/1?view=log#tail")
  })

  test("a port on another computer is asked for and remembered apart from the same port here", async () => {
    const home = { taskId: "T", machine: "deck", label: "Steam Deck" }
    const asked: object[] = []
    const client = {
      request: async (_op: string, args: object) => {
        asked.push(args)
        return { port: 5173, origin: `http://mac.local:${27800 + asked.length}`, ticket: "t", asked: 0 }
      },
    } as unknown as BridgeClient
    const here = await requestProxyGrant(client, DEV, false)
    const there = await requestProxyGrant(client, DEV, false, { home })
    expect(asked).toEqual([
      { port: 5173, own: true },
      { port: 5173, own: true, taskId: "T", machine: "deck" },
    ])
    expect(readyProxyGrant(DEV)).toBe(here)
    expect(readyProxyGrant(DEV, home)).toBe(there)
  })

  test("the same port of two hosts, and http and https of one, are asked for apart; localhost as before", async () => {
    expect(askedOf(DEV, undefined)).toEqual({ port: 5173 })
    expect(askedOf(at("https://192.168.1.20:5173/"), undefined)).toEqual({
      port: 5173,
      host: "192.168.1.20",
      tls: true,
    })
    let n = 0
    const client = {
      request: async () => ({ port: 5173, origin: `http://mac.local:${27800 + n++}`, ticket: "t", asked: 0 }),
    } as unknown as BridgeClient
    const urls = [
      "http://localhost:5173",
      "https://localhost:5173",
      "http://192.168.1.20:5173",
      "http://nas.local:5173",
    ]
    const grants = await Promise.all(urls.map((url) => requestProxyGrant(client, at(url), false)))
    expect(urls.map((url) => readyProxyGrant(at(url)))).toEqual(grants)
    expect(new Set(grants).size).toBe(4)
  })

  test("a lost page stays under a note, and gives way to the message once a load of it failed", () => {
    const view = (state: PortView["state"], missed: number): PortView => ({ state, missed, seen: `${state} ${missed}` })
    expect(troubleOf(null, null)).toBeNull()
    expect(troubleOf(view("open", 2), 2)).toBeNull()
    expect(troubleOf(view("closed", 0), null)).toEqual({ state: "closed", covers: true })
    expect(troubleOf(view("away", 2), 2)).toEqual({ state: "away", covers: false })
    expect(troubleOf(view("away", 3), 2)).toEqual({ state: "away", covers: true })
  })

  test("a preview on its own origin needs no service worker and keeps its address across a reconnect", async () => {
    let asked = 0
    const client = {
      request: async (_op: string, args: { port: number; own: boolean }) => {
        expect(args).toEqual({ port: 3430, own: true })
        return { port: 3430, origin: "http://mac.local:27800", ticket: `t${++asked}`, asked }
      },
    } as unknown as BridgeClient
    const first = await requestProxyGrant(client, OTHER, false)
    expect(readyProxyGrant(OTHER)).toBe(first)
    const next = await requestProxyGrant(client, OTHER, false, { refresh: true })
    const from = (grant: typeof first) => buildProxyFrameUrl(grant, "http://localhost:3430/a?b=1#c")
    expect(from(first)).toBe("http://mac.local:27800/a?b=1#c")
    expect(from(next)).toBe(from(first))
  })

  test("watchProxyReconnect preserves cached grants while open and invalidates only after an actual reconnect", async () => {
    const conn = createStore<ConnView>({ state: "open", hello: null, failures: 0 })
    let grantSeq = 0
    const client = {
      conn,
      onOpen: () => () => {},
      request: async () => ({
        grant: `grant_${++grantSeq}_1234567890`,
        port: 3430,
        basePath: `/__port/grant_${grantSeq}_1234567890/`,
      }),
    } as unknown as BridgeClient

    watchProxyReconnect(client)
    const first = await requestProxyGrant(client, OTHER, false)
    expect(cachedProxyGrant(OTHER)).toBe(first)
    const epochBefore = proxyGrantEpoch.get()

    watchProxyReconnect(client)
    expect(cachedProxyGrant(OTHER)).toBe(first)
    expect(proxyGrantEpoch.get()).toBe(epochBefore)

    conn.set({ state: "retrying", hello: null, failures: 1 })
    conn.set({ state: "open", hello: null, failures: 0 })
    expect(cachedProxyGrant(OTHER)).toBeUndefined()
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
