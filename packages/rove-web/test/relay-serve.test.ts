import { afterEach, expect, test } from "bun:test"
import { type Site, siteOf } from "@sma1lboy/rove-core/lib/pure/preview/lan-address.ts"
import type { BridgeClient } from "../src/bridge.ts"
import { clearProxyTestState } from "../src/browser/local-proxy-client.ts"
import { pathUnder, servePreview } from "../src/browser/preview/relay-serve.ts"
import type { RelayStreamInit, RelayTransport } from "../src/relay/relay-transport.ts"

const worker = Object.getOwnPropertyDescriptor(navigator, "serviceWorker")
afterEach(() => {
  clearProxyTestState()
  if (worker) Object.defineProperty(navigator, "serviceWorker", worker)
  else Reflect.deleteProperty(navigator, "serviceWorker")
})

test("a previewed page's path cannot leave its own dev server", () => {
  expect(pathUnder("/a/b?x=1")).toBe("/a/b?x=1")
  for (const path of ["/../../auth", "/%2e%2e/%2E%2E/auth", "/..\\..\\auth"]) expect(pathUnder(path)).toBe("/auth")
  for (const path of ["auth", "", "@evil.example/", undefined, 1]) expect(pathUnder(path)).toBeNull()
})

test("its requests carry Rove's grant, none of the headers Rove decides on, and never tell the page the grant", async () => {
  Object.defineProperty(navigator, "serviceWorker", { value: {}, configurable: true })
  const sent: { path: string; headers: unknown }[] = []
  const transport = {
    fetchStream: async (path: string, init: RelayStreamInit) => {
      sent.push({ path, headers: init.headers })
      init.onHeaders?.(200, { "content-type": "text/plain" })
    },
  } as unknown as RelayTransport
  const grant = { grant: "g".repeat(32), port: 5173, basePath: "/", outer: "https://label.example.net" }
  const client = { request: async () => grant } as unknown as BridgeClient
  const { port, stop } = servePreview(client, siteOf("http://localhost:5173") as Site, transport)
  const { port1, port2 } = new MessageChannel()
  const said: unknown[] = []
  const over = new Promise<void>((done) => {
    port1.onmessage = ({ data }) => {
      said.push(data)
      if (data.type === "end") done()
    }
  })
  const headers = { accept: "text/plain", Host: "x", cookie: "a=1", "X-Forwarded-For": "1", upgrade: "websocket" }
  port.postMessage({ type: "fetch", path: "/../../auth", method: "GET", headers }, [port2])
  await over
  expect(sent).toEqual([{ path: `/__port/${grant.grant}/auth`, headers: { accept: "text/plain" } }])
  expect(JSON.stringify(said)).not.toContain(grant.grant)
  stop()
  port1.close()
})

test("closing the preview ends its streams and sockets", async () => {
  Object.defineProperty(navigator, "serviceWorker", { value: {}, configurable: true })
  const ended: string[] = []
  const [streaming, connected] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()]
  const done = Promise.withResolvers<void>()
  const end = (what: string) => {
    ended.push(what)
    if (ended.length === 2) done.resolve()
  }
  const transport = {
    fetchStream: (_: string, init: RelayStreamInit) => {
      streaming.resolve()
      return new Promise<void>((resolve) => {
        init.signal?.addEventListener("abort", () => {
          end("stream")
          resolve()
        })
      })
    },
    openProxySocket: async () => ({ onmessage: null, onclose: null, send() {}, close: () => end("socket") }),
  } as unknown as RelayTransport
  const grant = { grant: "g".repeat(32), port: 5173, basePath: "/", outer: "https://label.example.net" }
  const { port, stop } = servePreview(
    { request: async () => grant } as unknown as BridgeClient,
    siteOf("http://localhost:5173") as Site,
    transport,
  )
  const [stream, socket] = [new MessageChannel(), new MessageChannel()]
  socket.port1.onmessage = ({ data }) => data.type === "open" && connected.resolve()
  port.postMessage({ type: "fetch", path: "/events", method: "GET", headers: {} }, [stream.port2])
  await streaming.promise
  port.postMessage({ type: "socket", path: "/ws", protocols: [] }, [socket.port2])
  await connected.promise
  stop()
  await done.promise
  expect(ended.sort()).toEqual(["socket", "stream"])
  stream.port1.close()
  socket.port1.close()
})
