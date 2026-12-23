import { afterEach, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { brotliDecompressSync } from "node:zlib"
import { TaskFeed } from "../src/feeds/feed.ts"
import type { PtyHostClient } from "../src/feeds/terminal.ts"
import type { RoveOps } from "../src/rove-ops.ts"
import { type BridgeDeps, startBridgeServer } from "../src/transport/server.ts"

const TOKEN = "w".repeat(43)

const servers: Array<{ stop: (force?: boolean) => void }> = []
afterEach(() => {
  for (const s of servers.splice(0)) s.stop(true)
})

function webRoot(): string {
  const parent = mkdtempSync(join(tmpdir(), "rove-web-"))
  const root = join(parent, "root")
  mkdirSync(join(root, "assets"), { recursive: true })
  writeFileSync(join(root, "index.html"), "<!doctype html><title>shell</title>")
  writeFileSync(join(root, "assets", "app-abc.js"), "console.log(1)")
  writeFileSync(join(parent, "rove-web-secret.txt"), "outside")
  return root
}

function start(extra: Partial<BridgeDeps> = {}): { http: string; ws: string; lines: string[] } {
  const lines: string[] = []
  const unused = async (): Promise<never> => {
    throw new Error("not used")
  }
  const ops: RoveOps = {
    tasks: async () => ({ tasks: [], attention: [], gates: [] }),
    engines: async () => [],
    repos: async () => [],
    createTask: unused,
    deleteTask: unused,
    landTask: unused,
    tabs: async () => [],
    paneReader: async () => "none",
    newTab: unused,
    closeTab: unused,
    reviveTab: unused,
    worktreeOf: async () => "/tmp",
    viewedSession: () => null,
    diffFiles: unused,
    diffFile: unused,
    diffRefs: unused,
    dismissAttention: unused,
  }
  const pty: PtyHostClient = { request: unused, on: () => () => {}, close: () => {} }
  const deps: BridgeDeps = {
    token: TOKEN,
    ops,
    feed: new TaskFeed(ops.tasks),
    openPty: () => pty,
    roveVersion: "test",
    log: (line) => lines.push(line),
    api: { verb: unused, rpc: unused },
    areaOps: {},
    ...extra,
  }
  const server = startBridgeServer(deps, { hostname: "127.0.0.1", port: 0 })
  servers.push(server)
  return { http: `http://127.0.0.1:${server.port}`, ws: `ws://127.0.0.1:${server.port}/ws`, lines }
}

function open(url: string, protocols: string[]): Promise<WebSocket> {
  const ws = new WebSocket(url, protocols)
  const { promise, resolve, reject } = Promise.withResolvers<WebSocket>()
  ws.onopen = () => resolve(ws)
  ws.onerror = () => reject(new Error("refused"))
  return promise
}

describe("browser token", () => {
  test("a token offered as a subprotocol opens a socket, and only rove.v1 is echoed back", async () => {
    const h = start()
    const ws = await open(h.ws, ["rove.v1", `rove.bearer.${TOKEN}`])
    expect(ws.protocol).toBe("rove.v1")
    ws.close()
  })

  test("a wrong subprotocol token is refused and never logged", async () => {
    const h = start()
    await expect(open(h.ws, ["rove.v1", `rove.bearer.${"x".repeat(43)}`])).rejects.toThrow()
    expect(h.lines.join("\n")).not.toContain("x".repeat(43))
  })
})

describe("origin", () => {
  const upgrade = (url: string, headers: Record<string, string>) =>
    fetch(url.replace("ws://", "http://"), {
      headers: {
        Upgrade: "websocket",
        Connection: "Upgrade",
        "Sec-WebSocket-Version": "13",
        "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
        ...headers,
      },
    }).then((r) => r.status)

  test("another site holding the token gets no socket", async () => {
    const h = start()
    expect(await upgrade(h.ws, { Origin: "https://evil.example", Authorization: `Bearer ${TOKEN}` })).toBe(403)
  })

  test("a same-origin browser without the token still gets no socket", async () => {
    const h = start()
    expect(await upgrade(h.ws, { Origin: h.http })).toBe(401)
  })
})

describe("static client", () => {
  test("only the app's own pages name the sites that may embed them, and nothing else in the policy moves", async () => {
    const root = webRoot()
    for (const name of ["widget-frame.html", "artifact-frame.html"]) writeFileSync(join(root, name), "<!doctype html>")
    const plain = start({ web: { root } })
    const listed = start({ web: { root }, frameAncestors: ["https://app.example.com", "http://localhost:4100"] })
    const none = start({ web: { root }, frameAncestors: [] })
    const policy = async (h: { http: string }, path: string) =>
      (await fetch(`${h.http}${path}`)).headers.get("content-security-policy") ?? ""
    for (const path of ["/", "/index.html", "/tasks/abc", "/widget-frame.html", "/artifact-frame.html"]) {
      const before = await policy(plain, path)
      expect(await policy(none, path)).toBe(before)
      expect(await policy(listed, path)).toBe(
        before.replace(
          "frame-ancestors 'none'",
          "frame-ancestors 'self' https://app.example.com http://localhost:4100",
        ),
      )
    }
    expect(await policy(listed, "/")).toContain("frame-ancestors 'self' https://app.example.com")
    expect(await policy(listed, "/widget-frame.html")).toContain("frame-ancestors 'self'")
  })

  test("serves the shell for / and client routes, assets by path, with a CSP", async () => {
    const h = start({ web: { root: webRoot() } })
    const shell = await fetch(`${h.http}/`)
    expect(shell.status).toBe(200)
    expect(await shell.text()).toContain("shell")
    expect(shell.headers.get("content-security-policy")).toContain("default-src 'self'")
    expect(shell.headers.get("content-security-policy")).toContain("frame-ancestors 'none'")
    expect(shell.headers.get("content-security-policy")).toContain("frame-src https: http://localhost:*")
    expect(await (await fetch(`${h.http}/tasks/abc`)).text()).toContain("shell")
    const asset = await fetch(`${h.http}/assets/app-abc.js`)
    expect(asset.headers.get("cache-control")).toContain("immutable")
    const gone = await fetch(`${h.http}/assets/missing.js`)
    expect(gone.status).toBe(404)
    expect(gone.headers.get("cache-control")).toBe("no-store")
  })

  test("text goes out brotli or gzipped to a browser that accepts it with ETag/304; fonts and a rebuilt shell are served as they are", async () => {
    const root = webRoot()
    writeFileSync(join(root, "assets", "font-abc.woff2"), "wOF2-bytes")
    const h = start({ web: { root } })
    const raw = (path: string, enc: string, extra: Record<string, string> = {}) =>
      fetch(`${h.http}${path}`, { headers: { "Accept-Encoding": enc, ...extra }, decompress: false })
    const brJs = await raw("/assets/app-abc.js", "gzip, deflate, br")
    expect(brJs.headers.get("content-encoding")).toBe("br")
    expect(brJs.headers.get("vary")).toBe("Accept-Encoding")
    expect(brJs.headers.get("cache-control")).toContain("immutable")
    const etag = brJs.headers.get("etag")
    expect(etag).toBeTruthy()
    expect(new TextDecoder().decode(brotliDecompressSync(new Uint8Array(await brJs.arrayBuffer())))).toBe(
      "console.log(1)",
    )
    const notMod = await raw("/assets/app-abc.js", "gzip, deflate, br", { "If-None-Match": etag as string })
    expect(notMod.status).toBe(304)
    const gzJs = await raw("/assets/app-abc.js", "gzip, deflate")
    expect(gzJs.headers.get("content-encoding")).toBe("gzip")
    expect(new TextDecoder().decode(Bun.gunzipSync(new Uint8Array(await gzJs.arrayBuffer())))).toBe("console.log(1)")
    const plain = await raw("/assets/app-abc.js", "identity")
    expect(plain.headers.get("content-encoding")).toBeNull()
    expect(await plain.text()).toBe("console.log(1)")
    expect((await raw("/assets/font-abc.woff2", "gzip")).headers.get("content-encoding")).toBeNull()
    expect((await raw("/assets/app-abc.js", "gzip;q=0, identity")).headers.get("content-encoding")).toBeNull()
    expect(await (await fetch(`${h.http}/`)).text()).toContain("<title>shell")
    writeFileSync(join(root, "index.html"), "<!doctype html><title>rebuilt shell</title>")
    expect(await (await fetch(`${h.http}/`)).text()).toContain("rebuilt shell")
  })

  test("a traversal path never leaves the root", async () => {
    const h = start({ web: { root: webRoot() } })
    const res = await fetch(`${h.http}/%2e%2e/rove-web-secret.txt`)
    expect(await res.text()).not.toContain("outside")
  })

  test("without --web a plain GET is not a page", async () => {
    const h = start()
    expect((await fetch(`${h.http}/`)).status).toBe(401)
  })
})
