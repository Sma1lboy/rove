import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs"
import { type Server, type Socket, createServer, connect as dial } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { heldDir } from "../src/transport/held-file.ts"
import { LocalPortProxy } from "../src/transport/local-proxy.ts"
import { forThisBrowserOnly } from "../src/transport/preview/hand-on.ts"
import { AUTH, connect, start, stopServers } from "./server-harness.ts"

const MB = 1024 * 1024
const BUN_ENDS_A_STOPPED_FETCH = Bun.semver.satisfies(Bun.version, ">=1.4.0")
const ROVE = "https://rove.example.com"
const cleanup: Array<() => void> = []
let before: string | undefined

beforeEach(() => {
  before = process.env.ROVE_HOME_DIR
  const home = mkdtempSync(join(tmpdir(), "rove-preview-media-"))
  process.env.ROVE_HOME_DIR = home
  cleanup.push(() => rmSync(home, { recursive: true, force: true }))
})
afterEach(() => {
  for (const fn of cleanup.splice(0)) fn()
  stopServers()
  if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = before
})

const until = async (ask: () => boolean) => {
  for (const end = Date.now() + 10_000; !ask() && Date.now() < end; ) await Bun.sleep(10)
  expect(ask()).toBe(true)
}
const byteAt = (at: number) => (at * 31 + (at >> 8)) & 255
const bytesFrom = (from: number, length: number) => Uint8Array.from({ length }, (_, i) => byteAt(from + i))

async function files(http: "1.0" | "1.1", size: number, type = "video/mp4") {
  const asked: string[] = []
  const state = { sent: 0, ended: 0 }
  const server: Server = createServer((socket: Socket) => {
    socket.on("error", () => {})
    socket.once("data", (head) => {
      const range = /^range: bytes=(\d+)-(\d*)\r$/im.exec(String(head))
      asked.push(range ? `${range[1]}-${range[2]}` : "whole")
      const from = Number(range?.[1] ?? 0)
      const end = range?.[2] ? Math.min(size, Number(range[2]) + 1) : size
      const said = [
        `HTTP/${http} ${range ? "206 Partial Content" : "200 OK"}`,
        `Content-Type: ${type}`,
        `Content-Length: ${end - from}`,
        "Accept-Ranges: bytes",
        "Connection: close",
        ...(range ? [`Content-Range: bytes ${from}-${end - 1}/${size}`] : []),
      ]
      socket.write(`${said.join("\r\n")}\r\n\r\n`)
      let at = from
      const more = () => {
        while (at < end && !socket.destroyed) {
          const piece = bytesFrom(at, Math.min(64 * 1024, end - at))
          at += piece.length
          state.sent += piece.length
          if (!socket.write(piece)) return void socket.once("drain", more)
        }
        if (at >= end) socket.end()
      }
      socket.on("close", () => void state.ended++)
      more()
    })
  })
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready))
  cleanup.push(() => server.close())
  return { port: (server.address() as { port: number }).port, asked, state }
}

async function preview(port: number) {
  const localProxy = new LocalPortProxy({ preview: { host: "preview-*.example.com" } })
  const bridge = start({ localProxy, publicHost: "rove.example.com" })
  const http = bridge.url.replace("ws:", "http:").replace(/\/$/, "")
  const { ws, call } = await connect(bridge.url, { ...AUTH, Origin: ROVE })
  cleanup.push(() => ws.close())
  const { origin, ticket } = (await call("browser.proxyGrant", { port, own: true })).result as Record<string, string>
  const Host = new URL(origin as string).host
  const open = { method: "POST", body: ticket, headers: { Host, Origin: origin as string } }
  const Cookie = (await fetch(`${http}/__rove/open`, open)).headers.getSetCookie()[0]?.split(";")[0] ?? ""
  const headers = { Host, Cookie, Referer: `${origin}/` }
  const get = (more: Record<string, string> = {}, signal?: AbortSignal) =>
    fetch(`${http}/clip.mp4`, { headers: { ...headers, ...more }, ...(signal ? { signal } : {}) })
  return { get, headers, port: Number(new URL(http).port) }
}

const CLOUDFLARE = { "CF-Connecting-IP": "203.0.113.7" }

describe.each(["1.0", "1.1"] as const)("a video from an HTTP/%s server", (http) => {
  test("answers each range with that part, a second one too", async () => {
    const { port, asked } = await files(http, 3 * MB)
    const { get } = await preview(port)
    for (const [range, from, length] of [
      ["bytes=0-1", 0, 2],
      ["bytes=1500000-1500099", 1_500_000, 100],
      [`bytes=${2 * MB}-`, 2 * MB, MB],
    ] as const) {
      const res = await get({ ...CLOUDFLARE, Range: range })
      expect(res.status).toBe(206)
      expect(res.headers.get("content-range")).toBe(`bytes ${from}-${from + length - 1}/${3 * MB}`)
      expect(Buffer.compare(Buffer.from(await res.arrayBuffer()), Buffer.from(bytesFrom(from, length)))).toBe(0)
    }
    expect(asked).toEqual(["0-1", "1500000-1500099", `${2 * MB}-`])
  })

  test.each([3, 20])("asked for whole through Cloudflare, %d MB come with their length", async (mb) => {
    const { port } = await files(http, mb * MB, mb === 3 ? "audio/mpeg" : "video/mp4")
    const { get } = await preview(port)
    const res = await get(CLOUDFLARE)
    expect(res.status).toBe(200)
    expect(res.headers.get("content-length")).toBe(String(mb * MB))
    expect(Buffer.compare(Buffer.from(await res.arrayBuffer()), Buffer.from(bytesFrom(0, mb * MB)))).toBe(0)
  })
})

test("a part of a video says how long it is, without Cloudflare too", async () => {
  const { port } = await files("1.1", 3 * MB)
  const { get } = await preview(port)
  for (const [headers, length] of [
    [{}, 3 * MB],
    [{ Range: `bytes=${2 * MB}-` }, MB],
  ] as const) {
    const res = await get(headers)
    expect(res.headers.get("content-length")).toBe(String(length))
    expect(Buffer.compare(Buffer.from(await res.arrayBuffer()), Buffer.from(bytesFrom(3 * MB - length, length)))).toBe(
      0,
    )
  }
})

test("a large file is not gathered in memory, and stopping early ends the request to the server", async () => {
  const { port, state } = await files("1.1", 400 * MB)
  const { headers, port: bridge } = await preview(port)
  const ask = (more: string) => {
    const socket = dial(bridge, "127.0.0.1").resume()
    const lines = Object.entries({ ...headers, ...CLOUDFLARE }).map(([name, value]) => `${name}: ${value}\r\n`)
    socket.write(`GET /clip.mp4 HTTP/1.1\r\n${lines.join("")}${more}\r\n`)
    return socket
  }
  Bun.gc(true)
  const memory = process.memoryUsage().rss
  for (const [more, ended] of [
    ["", 1],
    ["Range: bytes=0-\r\n", 2],
  ] as const) {
    state.sent = 0
    const socket = ask(more)
    await until(() => state.sent > 12 * MB)
    socket.destroy()
    if (BUN_ENDS_A_STOPPED_FETCH) await until(() => state.ended === ended)
    expect(state.sent).toBeLessThan(400 * MB)
  }
  Bun.gc(true)
  if (BUN_ENDS_A_STOPPED_FETCH) expect(process.memoryUsage().rss - memory).toBeLessThan(150 * MB)
  await until(() => !existsSync(heldDir()) || readdirSync(heldDir()).length === 0)
}, 30_000)

test("no shared cache may keep what a preview answers", async () => {
  const { port } = await files("1.1", 1000)
  const { get } = await preview(port)
  expect((await get()).headers.get("cache-control")).toBe("private")
  expect(forThisBrowserOnly("public, max-age=31536000, s-maxage=60, immutable")).toBe(
    "private, max-age=31536000, immutable",
  )
  expect(forThisBrowserOnly("no-store")).toBe("private, no-store")
})
