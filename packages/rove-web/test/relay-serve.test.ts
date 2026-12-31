import { afterEach, expect, test } from "bun:test"
import { type Site, siteOf } from "@sma1lboy/rove-core/lib/pure/preview/lan-address.ts"
import type { BridgeClient } from "../src/bridge.ts"
import { clearProxyTestState, handleProxyWsOpen, requestProxyGrant } from "../src/browser/local-proxy-client.ts"
import { pathUnder, servePreview } from "../src/browser/preview/relay-serve.ts"
import type { RelayProxySocket, RelayStreamInit, RelayTransport } from "../src/relay/relay-transport.ts"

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

const markOf = (path: string) => new URL(path, "http://localhost").searchParams.get("_rove_wsm")

function bridgeSocket(end: () => void = () => {}) {
  const asked = Promise.withResolvers<{ path: string; sock: RelayProxySocket }>()
  const openProxySocket = async (path: string) => {
    const sock: RelayProxySocket = { onmessage: null, onclose: null, send() {}, close: end }
    queueMicrotask(() => queueMicrotask(() => asked.resolve({ path, sock })))
    return sock
  }
  return { asked: asked.promise, openProxySocket }
}

test("a page's socket opens, speaks and ends as the dev server's did, and a lost tunnel is no clean end", async () => {
  Object.defineProperty(navigator, "serviceWorker", { value: {}, configurable: true })
  const grant = { grant: "g".repeat(32), port: 5173, basePath: "/", outer: "https://label.example.net" }
  const client = { request: async () => grant } as unknown as BridgeClient
  await requestProxyGrant(client, siteOf("http://localhost:5173") as Site, true)
  const hear = async (then: (sock: RelayProxySocket, mark: string) => void) => {
    const { asked, openProxySocket } = bridgeSocket()
    const { port1, port2 } = new MessageChannel()
    const said: unknown[] = []
    const over = new Promise<void>((done) => {
      port1.onmessage = ({ data }) => {
        said.push(data)
        if (data.type === "close") done()
      }
    })
    void handleProxyWsOpen({ grant: grant.grant, path: "/ws?a", protocols: ["x", "y"] }, port2, {
      openProxySocket,
    } as unknown as RelayTransport)
    const { path, sock } = await asked
    expect(path).toStartWith(`/__port/${grant.grant}/ws?a&_rove_wsp=x%2Cy&`)
    then(sock, markOf(path) ?? "?")
    await over
    port1.close()
    return said
  }
  const restarted = await hear((sock, mark) => {
    sock.onmessage?.(`${mark}{"protocol":"y"}`)
    sock.onmessage?.("hello")
    sock.onmessage?.(`${mark}{"code":1012,"reason":"restart"}`)
  })
  expect(restarted).toEqual([
    { type: "open", protocol: "y" },
    { type: "message", text: "hello" },
    { type: "close", code: 1012, reason: "restart" },
  ])
  const failed = [{ type: "error" }, { type: "close", code: 1006, reason: "" }]
  expect(await hear((sock, mark) => sock.onmessage?.(`${mark}{"code":1006,"reason":""}`))).toEqual(failed)
  expect(await hear((sock) => sock.onclose?.())).toEqual(failed)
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
  const { asked, openProxySocket } = bridgeSocket(() => end("socket"))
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
    openProxySocket,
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
  const { path, sock } = await asked
  sock.onmessage?.(`${markOf(path)}{"protocol":""}`)
  await connected.promise
  stop()
  await done.promise
  expect(ended.sort()).toEqual(["socket", "stream"])
  stream.port1.close()
  socket.port1.close()
})
