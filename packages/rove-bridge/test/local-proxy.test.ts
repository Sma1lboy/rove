import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { RelayAgent } from "@hsinsekai-nanami/agent"
import { RelayTunnelClient } from "@hsinsekai-nanami/client"
import { LocalCookieJar, parseSetCookie, stripClientSetCookie } from "../src/transport/local-proxy-cookies.ts"
import { PROXY_MAX_RELAY_FRAME_BYTES, buildLocalProxyShim, injectHtmlShim } from "../src/transport/local-proxy-shim.ts"
import { LocalPortProxy } from "../src/transport/local-proxy.ts"
import { startRelay } from "./relay-fixture.ts"
import { AUTH, TOKEN, connect, start, stopServers } from "./server-harness.ts"

const CODE = "p".repeat(43)
const cleanup: Array<() => void> = []

afterEach(() => {
  for (const fn of cleanup.splice(0)) fn()
  stopServers()
})

function startUpstream() {
  const seenWsHeaders: Array<{
    host: string | null
    origin: string | null
    cookie: string | null
    proto: string | null
  }> = []
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req, srv) {
      const url = new URL(req.url)
      if (req.headers.get("upgrade")?.toLowerCase() === "websocket") {
        const proto = req.headers.get("sec-websocket-protocol")
        seenWsHeaders.push({
          host: req.headers.get("host"),
          origin: req.headers.get("origin"),
          cookie: req.headers.get("cookie"),
          proto,
        })
        if (srv.upgrade(req, { headers: proto ? { "Sec-WebSocket-Protocol": proto } : undefined })) return undefined
        return new Response("ws upgrade failed", { status: 400 })
      }
      if (url.pathname === "/") {
        return new Response("<!doctype html><html><head><title>Magpie</title></head><body>ok</body></html>", {
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "X-Frame-Options": "DENY",
            "Content-Security-Policy": "frame-ancestors 'none'; default-src 'self'",
          },
        })
      }
      if (url.pathname === "/api/login" && req.method === "POST") {
        const expectedHost = `localhost:${srv.port}`
        const expectedOrigin = `http://${expectedHost}`
        if (
          req.headers.get("sec-fetch-site") !== "same-origin" ||
          req.headers.get("host") !== expectedHost ||
          req.headers.get("origin") !== expectedOrigin
        ) {
          return new Response("cross-origin rejected", { status: 403 })
        }
        const headers = new Headers({ "Content-Type": "application/json" })
        headers.append("Set-Cookie", "magpie_web_3430=secret-session; HttpOnly; SameSite=Lax; Path=/")
        headers.append("Set-Cookie", "ui_theme=dark; Path=/")
        return new Response(JSON.stringify({ ok: true, body: await req.text() }), { headers })
      }
      if (url.pathname === "/api/me") {
        const cookie = req.headers.get("cookie") ?? ""
        if (!cookie.includes("magpie_web_3430=secret-session")) {
          return new Response("unauthorized", { status: 401 })
        }
        return Response.json({ cookie, host: req.headers.get("host") })
      }
      if (url.pathname === "/api/logout" && req.method === "POST") {
        return new Response("bye", {
          headers: { "Set-Cookie": "magpie_web_3430=; HttpOnly; Max-Age=0; Path=/" },
        })
      }
      if (url.pathname === "/redirect-rel") {
        return new Response(null, { status: 302, headers: { Location: "/dashboard?tab=1" } })
      }
      if (url.pathname === "/redirect-abs") {
        return new Response(null, { status: 302, headers: { Location: `http://localhost:${srv.port}/console` } })
      }
      if (url.pathname === "/redirect-ext") {
        return new Response(null, { status: 302, headers: { Location: "https://example.com/auth" } })
      }
      if (url.pathname === "/api/events") {
        let timer: ReturnType<typeof setTimeout> | null = null
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode("data: first\n\n"))
            timer = setTimeout(() => {
              try {
                controller.enqueue(new TextEncoder().encode("data: second\n\n"))
                controller.close()
              } catch {}
            }, 80)
          },
          cancel() {
            if (timer) clearTimeout(timer)
          },
        })
        return new Response(stream, { headers: { "Content-Type": "text/event-stream" } })
      }
      return new Response("not found", { status: 404 })
    },
    websocket: {
      message(ws, msg) {
        if (typeof msg === "string") ws.send(`echo:${msg}`)
        else ws.send(new Uint8Array([0xff, ...new Uint8Array(msg)]))
      },
    },
  })
  cleanup.push(() => server.stop(true))
  return { port: server.port ?? 0, seenWsHeaders }
}

describe("LocalCookieJar", () => {
  test("stores HttpOnly cookies per credential and port, enforces path and expiry, and strips HttpOnly for clients", () => {
    const jar = new LocalCookieJar()
    const now = 1_700_000_000_000
    jar.store("dev-a", 3430, ["magpie_web_3430=s1; HttpOnly; Path=/", "scoped=v; Path=/admin"], "/", now)
    jar.store("dev-b", 3430, ["magpie_web_3430=s2; HttpOnly; Path=/"], "/", now)
    expect(jar.headerFor("dev-a", 3430, "/api/me", null, now)).toBe("magpie_web_3430=s1")
    expect(jar.headerFor("dev-a", 3430, "/admin/panel", null, now)).toBe("scoped=v; magpie_web_3430=s1")
    expect(jar.headerFor("dev-b", 3430, "/api/me", null, now)).toBe("magpie_web_3430=s2")
    expect(jar.headerFor("dev-a", 5173, "/api/me", null, now)).toBeNull()
    expect(jar.headerFor("dev-a", 3430, "/api/me", "magpie_web_3430=spoof; client=1", now)).toBe(
      "magpie_web_3430=s1; client=1",
    )
    jar.store("dev-a", 3430, ["magpie_web_3430=; HttpOnly; Max-Age=0; Path=/"], "/", now)
    expect(jar.headerFor("dev-a", 3430, "/api/me", null, now)).toBeNull()
    expect(stripClientSetCookie("magpie_web_3430=s1; HttpOnly; Path=/")).toBeNull()
    expect(stripClientSetCookie("ui=dark; Domain=localhost; Secure; Path=/sub")).toBe("ui=dark; Path=/")
    expect(parseSetCookie("a=1; Max-Age=10", "/x/y", now)?.expiresAt).toBe(now + 10_000)
  })

  test("persists HttpOnly session cookies across bridge restarts with 0600 permissions, prunes expired ones, and clears on revoke", () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-proxy-jar-"))
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
    const jarPath = join(dir, "local-proxy-cookies.json")
    let clock = 1_700_000_000_000
    const jar1 = new LocalCookieJar(jarPath, () => clock)
    jar1.store(
      "web-login-1",
      3430,
      ["magpie_web_3430=secret; HttpOnly; Path=/", "short=v; HttpOnly; Max-Age=5; Path=/"],
      "/",
      clock,
    )
    expect(statSync(jarPath).mode & 0o777).toBe(0o600)

    clock += 10_000
    const jar2 = new LocalCookieJar(jarPath, () => clock)
    expect(jar2.headerFor("web-login-1", 3430, "/api/me")).toBe("magpie_web_3430=secret")

    jar2.clearCredential("web-login-1")
    const jar3 = new LocalCookieJar(jarPath, () => clock)
    expect(jar3.headerFor("web-login-1", 3430, "/api/me")).toBeNull()
  })
})

describe("local proxy HTML shim", () => {
  test("injects into <head> before app scripts", () => {
    const shim = buildLocalProxyShim({ grant: "grant_1234567890abcdef", port: 3430, relayed: true })
    const out = injectHtmlShim("<!doctype html><html><head><script src='/app.js'></script></head></html>", shim)
    expect(out.indexOf("__rovePortProxy")).toBeGreaterThan(out.indexOf("<head>"))
    expect(out.indexOf("__rovePortProxy")).toBeLessThan(out.indexOf("/app.js"))
  })

  test("a page with no <html> or <head> keeps its doctype first, so it is not drawn in quirks mode", () => {
    const shim = buildLocalProxyShim({ grant: "grant_1234567890abcdef", port: 3430, relayed: true })
    const out = injectHtmlShim("<!-- built -->\n<!DOCTYPE html><meta charset='utf-8'><p>hi</p>", shim)
    expect(out.startsWith("<!-- built -->\n<!DOCTYPE html><script>")).toBe(true)
    expect(out.endsWith("</script><meta charset='utf-8'><p>hi</p>")).toBe(true)
    expect(injectHtmlShim("<p>hi</p>", shim).startsWith("<script>")).toBe(true)
  })
})

describe("bridge local port proxy", () => {
  test("enforces auth, blocks bridge own port, isolates HttpOnly cookies, satisfies CrossOriginProtection, and rewrites redirects", async () => {
    const upstream = startUpstream()
    const proxy = new LocalPortProxy({ keepaliveMs: 30 })
    const bridge = start({ localProxy: proxy })
    const bridgeHttp = bridge.url.replace("ws://", "http://").replace(/\/$/, "")
    const bridgePort = Number(new URL(bridgeHttp).port)
    const { ws, call } = await connect(bridge.url, AUTH)
    cleanup.push(() => ws.close())

    const hello = await call("hello")
    expect(hello.ok).toBe(true)
    expect((hello.result as { localProxy?: boolean }).localProxy).toBe(true)

    const blocked = await call("browser.proxyGrant", { port: bridgePort })
    expect(blocked.ok).toBe(false)
    expect(blocked.error?.code).toBe("PORT_BLOCKED")

    const badPort = await call("browser.proxyGrant", { port: 70000 })
    expect(badPort.ok).toBe(false)
    expect(badPort.error?.code).toBe("BAD_ARGS")

    const granted = await call("browser.proxyGrant", { port: upstream.port })
    expect(granted.ok).toBe(true)
    const { grant, basePath } = granted.result as { grant: string; basePath: string }

    const evil = await fetch(`${bridgeHttp}${basePath}`, { headers: { Origin: "https://evil.example" } })
    expect(evil.status).toBe(403)
    expect((await fetch(`${bridgeHttp}/__port/${"z".repeat(32)}/`)).status).toBe(401)

    const page = await fetch(`${bridgeHttp}${basePath}`)
    expect(page.status).toBe(200)
    expect(page.headers.get("x-frame-options")).toBeNull()
    expect(page.headers.get("content-security-policy")).toStartWith("sandbox allow-scripts ")
    expect(await page.text()).toContain("__rovePortProxy")

    const login = await fetch(`${bridgeHttp}${basePath}api/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Sec-Fetch-Site": "cross-site" },
      body: JSON.stringify({ user: "owner" }),
    })
    expect(login.status).toBe(200)
    expect(login.headers.getSetCookie()).toEqual([])

    const me = await fetch(`${bridgeHttp}${basePath}api/me`)
    expect(me.status).toBe(200)
    const meBody = (await me.json()) as { cookie: string; host: string }
    expect(meBody.cookie).toContain("magpie_web_3430=secret-session")
    expect(meBody.host).toBe(`localhost:${upstream.port}`)

    const viaReferer = await fetch(`${bridgeHttp}/api/me`, {
      headers: { Referer: `${bridgeHttp}${basePath}` },
    })
    expect(viaReferer.status).toBe(200)

    const rRel = await fetch(`${bridgeHttp}${basePath}redirect-rel`, { redirect: "manual" })
    expect(rRel.status).toBe(302)
    expect(rRel.headers.get("location")).toBe(`/__port/${grant}/dashboard?tab=1`)
    const rAbs = await fetch(`${bridgeHttp}${basePath}redirect-abs`, { redirect: "manual" })
    expect(rAbs.headers.get("location")).toBe(`/__port/${grant}/console`)
    const rExt = await fetch(`${bridgeHttp}${basePath}redirect-ext`, { redirect: "manual" })
    expect(rExt.headers.get("location")).toBe("https://example.com/auth")

    await fetch(`${bridgeHttp}${basePath}api/logout`, { method: "POST" })
    expect((await fetch(`${bridgeHttp}${basePath}api/me`)).status).toBe(401)
  })

  test("proxies HTTP, HttpOnly cookies, SSE keepalive, and bidirectional WebSocket with subprotocol over the E2E relay tunnel", async () => {
    const upstream = startUpstream()
    const relay = startRelay()
    const proxy = new LocalPortProxy({ keepaliveMs: 25 })
    const ingress = start({ tokenInQuery: true, localProxy: proxy })
    const ingressHttp = ingress.url.replace("ws://", "http://").replace(/\/$/, "")
    const ingressPort = Number(new URL(ingressHttp).port)
    const connected = Promise.withResolvers<void>()
    const agent = new RelayAgent({
      serverUrl: relay.url,
      code: CODE,
      localPort: ingressPort,
      quiet: true,
      onStateChange: (s) => s.state === "connected" && connected.resolve(),
    })
    agent.start()
    cleanup.push(() => agent.stop(), relay.stop)
    await connected.promise

    const client = new RelayTunnelClient({ serverUrl: relay.url, code: CODE, quiet: true })
    cleanup.push(() => client.close())
    await client.connect()

    const bridgeSock = await client.openSocket(`/ws?token=${TOKEN}`)
    const grantReply = Promise.withResolvers<{ ok: boolean; result: { grant: string; basePath: string } }>()
    bridgeSock.onmessage = (data) => {
      const frame = JSON.parse(String(data))
      if (frame.id === 1) grantReply.resolve(frame)
    }
    bridgeSock.send(JSON.stringify({ id: 1, op: "browser.proxyGrant", args: { port: upstream.port } }))
    const granted = await grantReply.promise
    expect(granted.ok).toBe(true)
    const { grant, basePath } = granted.result

    const loginRes = await client.fetch(`${basePath}api/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: '{"ok":true}',
    })
    expect(loginRes.status).toBe(200)

    const meRes = await client.fetch(`${basePath}api/me`)
    expect(meRes.status).toBe(200)
    expect(meRes.text()).toContain("magpie_web_3430=secret-session")

    const sseChunks: string[] = []
    let sseStatus = 0
    const sseRes = await client.fetch(`${basePath}api/events`, {
      onHeaders: (s) => {
        sseStatus = s
      },
      onChunk: (c) => sseChunks.push(new TextDecoder().decode(c)),
    })
    expect(sseStatus).toBe(200)
    expect(sseRes.status).toBe(200)
    const sseText = sseChunks.join("")
    expect(sseText).toContain("data: first")
    expect(sseText).toContain(": keepalive")
    expect(sseText).toContain("data: second")

    const proxyWs = await client.openSocket(`/__port/${grant}/hmr?_rove_wsp=vite-hmr`)
    const textReply = Promise.withResolvers<string>()
    const binReply = Promise.withResolvers<Uint8Array>()
    proxyWs.onmessage = (data) => {
      if (typeof data === "string") textReply.resolve(data)
      else binReply.resolve(data)
    }
    proxyWs.send("ping")
    expect(await textReply.promise).toBe("echo:ping")
    proxyWs.send(new Uint8Array([1, 2, 3]))
    expect([...(await binReply.promise)]).toEqual([0xff, 1, 2, 3])
    expect(upstream.seenWsHeaders[0]?.proto).toBe("vite-hmr")
    expect(upstream.seenWsHeaders[0]?.cookie).toContain("magpie_web_3430=secret-session")
    expect(upstream.seenWsHeaders[0]?.origin).toBe(`http://localhost:${upstream.port}`)
    proxyWs.close()

    const tooBig = new Uint8Array(PROXY_MAX_RELAY_FRAME_BYTES + 1)
    const bigRes = await fetch(`${ingressHttp}${basePath}api/login`, { method: "POST", body: tooBig })
    expect(bigRes.status).toBe(413)
  })
})
