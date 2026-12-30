import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { previewHostOf } from "../src/cli-args.ts"
import { LocalPortProxy } from "../src/transport/local-proxy.ts"
import type { PreviewOptions } from "../src/transport/preview/previews.ts"
import { sharedCredential } from "../src/transport/push.ts"
import { AUTH, TOKEN, connect, start, stopServers } from "./server-harness.ts"

const OWNER = sharedCredential(TOKEN)
const cleanup: Array<() => void> = []
afterEach(() => {
  for (const fn of cleanup.splice(0)) fn()
  stopServers()
})

function devServer(name: string) {
  const asked: string[] = []
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(req, srv) {
      const { pathname } = new URL(req.url)
      asked.push(`${req.method} ${pathname} ${req.headers.get("cookie") ?? ""}`.trim())
      if (pathname === "/ws" && srv.upgrade(req)) return undefined
      if (pathname === "/login") {
        const headers = new Headers({ "Clear-Site-Data": '"cookies"' })
        headers.append("Set-Cookie", "session=s3cret; HttpOnly; Path=/")
        headers.append("Set-Cookie", "theme=dark; Path=/")
        return new Response("in", { headers })
      }
      return new Response(
        `<head><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none'"></head><a href="http://localhost:${srv.port}/x">${name}</a>`,
        { headers: { "Content-Type": "text/html", "X-Frame-Options": "DENY" } },
      )
    },
    websocket: { message: (ws, m) => void ws.send(`${name}:${m}`) },
  })
  cleanup.push(() => void server.stop(true))
  return { port: server.port as number, asked }
}

const freePort = () => {
  const s = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") })
  const port = s.port as number
  void s.stop(true)
  return port
}

interface Granted {
  origin: string
  ticket: string
  asked: number
}

async function rove(preview: PreviewOptions = {}, extra: Record<string, unknown> = {}, page?: string) {
  const first = freePort()
  const localProxy = new LocalPortProxy({ preview: { portRange: { first, last: first + 40 }, ...preview } })
  const bridge = start({ localProxy, ...extra })
  const origin = page ?? bridge.url.replace("ws:", "http:").replace(/\/$/, "")
  const { ws, call } = await connect(bridge.url, { ...AUTH, Origin: origin })
  cleanup.push(() => ws.close())
  const grant = async (port: number) => {
    const reply = await call("browser.proxyGrant", { port, own: true })
    if (!reply.ok) throw new Error(reply.error?.code)
    return reply.result as Granted
  }
  const enter = async (port: number) => {
    const granted = await grant(port)
    const opened = await fetch(`${granted.origin}/__rove/open`, {
      method: "POST",
      body: granted.ticket,
      headers: { Origin: granted.origin },
    })
    expect(opened.status).toBe(204)
    const pass = opened.headers.getSetCookie()[0]?.split(";")[0] ?? ""
    return { ...granted, pass }
  }
  return { localProxy, bridge, page: origin, ws, call, grant, enter }
}

const HTML = { Accept: "text/html" }

describe("a preview on its own port", () => {
  test("shows nothing without its pass, and only a one-time ticket for that port gives one", async () => {
    const [a, b] = [devServer("a"), devServer("b")]
    const { grant, page } = await rove()
    const [toA, toB] = [await grant(a.port), await grant(b.port)]
    expect(new URL(toA.origin).port).not.toBe(new URL(toB.origin).port)
    expect(new URL(toA.origin).port).not.toBe(new URL(page).port)

    const entry = await fetch(`${toA.origin}/deep?x=1`, { headers: HTML })
    expect(entry.status).toBe(401)
    expect(entry.headers.get("content-security-policy")).toContain(`frame-ancestors 'self' ${page}`)
    expect((await fetch(`${toA.origin}/data.json`)).status).toBe(401)

    const redeem = (at: string, ticket: string, origin: string) =>
      fetch(`${at}/__rove/open`, { method: "POST", body: ticket, headers: { Origin: origin } })
    expect((await redeem(toA.origin, toA.ticket, page)).status).toBe(403)
    expect((await redeem(toB.origin, toA.ticket, toB.origin)).status).toBe(403)
    const again = await grant(a.port)
    expect(again.origin).toBe(toA.origin)
    expect(again.asked).toBeGreaterThan(toA.asked)
    const opened = await redeem(again.origin, again.ticket, again.origin)
    expect(opened.status).toBe(204)
    expect(opened.headers.getSetCookie()[0]).toMatch(/HttpOnly; SameSite=Strict/)
    expect((await redeem(again.origin, again.ticket, again.origin)).status).toBe(403)
    expect(a.asked).toEqual([])
  })

  test("serves the page framed by Rove alone, and keeps the dev server's cookies out of the browser", async () => {
    const dev = devServer("a")
    const { enter, page } = await rove()
    const { origin, pass } = await enter(dev.port)
    const own = { Cookie: `${pass}; rove_preview_1=other; stray=1`, Referer: `${origin}/` }

    const shown = await fetch(`${origin}/`, { headers: { ...HTML, Cookie: pass, Referer: `${page}/` } })
    expect(shown.status).toBe(200)
    expect(shown.headers.get("x-frame-options")).toBeNull()
    expect(shown.headers.get("content-security-policy")).toBe(`frame-ancestors 'self' ${page}`)
    const html = await shown.text()
    expect(html).not.toContain("<meta")
    expect(html).toContain(`<a href="${origin}/x">`)

    const login = await fetch(`${origin}/login`, { method: "POST", headers: { Cookie: pass, Origin: origin } })
    expect(login.headers.get("clear-site-data")).toBeNull()
    expect(login.headers.getSetCookie().join()).not.toMatch(/session|theme/)
    const cookies = (init: RequestInit = {}) => fetch(`${origin}/__rove/cookie?path=/`, { headers: own, ...init })
    expect(await (await cookies()).text()).toBe("theme=dark")
    for (const written of ["session=mine", "note=日本; path=/", "bad=1\n2"])
      await cookies({ method: "POST", body: written, headers: { Cookie: pass, Origin: origin } })
    expect(await (await cookies()).text()).toBe("theme=dark; note=日本")
    await fetch(`${origin}/after`, { headers: own })
    const sent = dev.asked.at(-1) ?? ""
    expect(sent).toContain("session=s3cret; theme=dark; note=")
    expect(sent).not.toMatch(/rove_preview|stray|mine/)
  })

  test("another preview, another site and a missing source get nothing, on http and with Sec-Fetch headers", async () => {
    const [a, b] = [devServer("a"), devServer("b")]
    const { enter, page } = await rove()
    const [from, to] = [await enter(a.port), await enter(b.port)]
    const both = `${from.pass}; ${to.pass}`
    const status = async (headers: Record<string, string>, method = "GET", path = "/") =>
      (await fetch(`${to.origin}${path}`, { method, headers: { Cookie: both, ...headers } })).status

    expect(await status({ Referer: `${to.origin}/` })).toBe(200)
    expect(await status({ "Sec-Fetch-Site": "same-origin" })).toBe(200)
    for (const other of [from.origin, "https://evil.example", "null"]) {
      expect(await status({ Origin: other }, "POST")).toBe(403)
      expect(await status({ Origin: other })).toBe(403)
      expect(await status({ ...HTML, Referer: `${other}/` })).toBe(401)
      expect(await status({ Origin: other }, "GET", "/__rove/cookie")).toBe(403)
    }
    expect(await status({})).toBe(403)
    const asked = b.asked.length
    expect(await status(HTML)).toBe(401)
    expect(await status({ ...HTML, "Sec-Fetch-Site": "same-site", "Sec-Fetch-Dest": "iframe" })).toBe(401)
    expect(b.asked.length).toBe(asked)
    expect(await status({ ...HTML, "Sec-Fetch-Site": "none" })).toBe(200)
    expect(await status({ ...HTML, "Sec-Fetch-Site": "same-site", Referer: `${page}/` })).toBe(200)
    expect(await status({ Referer: `${page}/` }, "GET", "/data.json")).toBe(403)

    const socket = (origin: string) =>
      new Promise<string>((resolve) => {
        const ws = new WebSocket(`${to.origin.replace("http", "ws")}/ws`, {
          headers: { Cookie: both, Origin: origin },
        } as unknown as string[])
        ws.onopen = () => ws.send("hi")
        ws.onmessage = (e) => {
          resolve(String(e.data))
          ws.close()
        }
        ws.onerror = () => resolve("refused")
      })
    expect(await socket(to.origin)).toBe("b:hi")
    expect(await socket(from.origin)).toBe("refused")
    expect(await socket(page)).toBe("refused")
  })

  test("stops listening when the last viewer has left, and at once when its credential is revoked", async () => {
    const dev = devServer("a")
    const { enter, ws, localProxy } = await rove({ afterLastViewerMs: 20 })
    const { origin, pass } = await enter(dev.port)
    const answers = () =>
      fetch(origin, { headers: { Cookie: pass, Referer: `${origin}/` } }).then(
        (r) => r.status,
        () => "closed",
      )
    expect(await answers()).toBe(200)
    ws.close()
    while ((await answers()) !== "closed") await Bun.sleep(5)

    const second = await rove()
    const held = await second.enter(dev.port)
    const live = new WebSocket(`${held.origin.replace("http", "ws")}/ws`, {
      headers: { Cookie: held.pass, Origin: held.origin },
    } as unknown as string[])
    const dropped = new Promise((resolve) => {
      live.onclose = resolve
    })
    await new Promise((resolve) => {
      live.onopen = resolve
    })
    second.localProxy.revokeCredential(OWNER)
    await dropped
    await expect(fetch(held.origin)).rejects.toThrow()
    localProxy.revokeCredential(OWNER)
  })

  test("a taken port is left alone for the next one, and the choice survives a restart", async () => {
    const [a, b] = [devServer("a"), devServer("b")]
    const portsPath = join(mkdtempSync(join(tmpdir(), "rove-preview-")), "ports.json")
    const first = freePort()
    const blocker = Bun.serve({ port: first, hostname: "127.0.0.1", fetch: () => new Response("mine") })
    const options = { portsPath, portRange: { first, last: first + 40 } }
    const one = await rove(options)
    const { origin } = await one.grant(a.port)
    expect(new URL(origin).port).not.toBe(String(first))
    expect(await (await fetch(`http://127.0.0.1:${first}`)).text()).toBe("mine")
    one.localProxy.revokeCredential(OWNER)
    await blocker.stop(true)

    const two = await rove(options)
    const other = await two.grant(b.port)
    expect(other.origin).not.toBe(origin)
    expect((await two.grant(a.port)).origin).toBe(origin)
  })

  test("a page from before this, and one at an IPv6 address, are refused instead of using Rove's origin", async () => {
    const dev = devServer("a")
    const { call } = await rove()
    expect((await call("browser.proxyGrant", { port: dev.port })).error?.code).toBe("CLIENT_OUTDATED")
    const proxy = new LocalPortProxy()
    proxy.previews.serveOn("127.0.0.1")
    const page = { origin: "http://[fe80::1]:7878", own: true, relayed: false, closed: new AbortController().signal }
    await expect(proxy.openFor("shared", dev.port, page)).rejects.toThrow("IPv6")
  })
})

describe("a preview on its own host name", () => {
  test("is answered by its name and never reaches Rove's own pages", async () => {
    const dev = devServer("a")
    const root = mkdtempSync(join(tmpdir(), "rove-preview-web-"))
    await Bun.write(join(root, "index.html"), "ROVE PAGE")
    const page = "https://rove.example.com"
    const {
      bridge,
      enter: _,
      grant,
    } = await rove({ host: "preview-*.example.com" }, { publicHost: "rove.example.com", web: { root } }, page)
    const { origin, ticket } = await grant(dev.port)
    expect(origin).toBe(`https://preview-${dev.port}.example.com`)
    const at = (path: string, headers: Record<string, string> = {}, init: RequestInit = {}) =>
      fetch(`${bridge.url.replace("ws:", "http:")}${path.slice(1)}`, {
        ...init,
        headers: { Host: new URL(origin).host, ...headers },
      })
    expect((await at("/", HTML)).status).toBe(401)
    expect((await at("/auth")).status).toBe(401)
    const opened = await at("/__rove/open", { Origin: origin }, { method: "POST", body: ticket })
    const cookie = opened.headers.getSetCookie()[0] ?? ""
    expect(cookie).toMatch(/^__Host-rove_preview=.*; Secure$/)
    const pass = cookie.split(";")[0] ?? ""
    const shown = await at("/", { ...HTML, Cookie: pass, Referer: `${page}/`, "Sec-Fetch-Site": "same-site" })
    expect(shown.status).toBe(200)
    expect(await shown.text()).not.toContain("ROVE PAGE")
    expect((await at("/", { Host: "preview-1.example.com", Cookie: pass, ...HTML })).status).toBe(401)
    expect(await (await at("/", { Host: "rove.example.com" })).text()).toBe("ROVE PAGE")
  })

  test("a name beside Rove's that is neither Rove nor a preview gets nothing", async () => {
    const root = mkdtempSync(join(tmpdir(), "rove-preview-stray-"))
    await Bun.write(join(root, "index.html"), "ROVE PAGE")
    const own = { publicHost: "rove.example.com", web: { root } }
    const status = (url: string, host: string) =>
      fetch(url.replace("ws:", "http:"), { headers: { Host: host } }).then((r) => r.status)
    const { bridge } = await rove({ host: "preview-*.example.com" }, own, "https://rove.example.com")
    for (const label of ["foo", "preview-abc", "preview-99999", "preview-0", "a.b"])
      expect(await status(bridge.url, `${label}.example.com`)).toBe(404)
    for (const host of ["rove.example.com", "localhost:7890", "127.0.0.1:7890", "192.168.1.5:7890"])
      expect(await status(bridge.url, host)).toBe(200)
    const unnamed = await rove({}, own, "https://rove.example.com")
    expect(await status(unnamed.bridge.url, "foo.example.com")).toBe(200)
    const localProxy = new LocalPortProxy({ preview: { host: "preview-*.example.com" } })
    const relay = start({ localProxy, tokenInQuery: true, web: { root } })
    expect(await status(relay.url, "127.0.0.1:7890")).toBe(200)
  })

  test("the pattern has to sit next to or under Rove's own name", () => {
    expect(previewHostOf("Preview-*.example.com", "rove.example.com")).toBe("preview-*.example.com")
    expect(previewHostOf("*.rove.example.com", "rove.example.com")).toBe("*.rove.example.com")
    for (const bad of [
      "preview.example.com",
      "*.other.com",
      "a.*.example.com",
      "*-*.example.com",
      "https://*.example.com",
    ])
      expect(() => previewHostOf(bad, "rove.example.com")).toThrow("--preview-host")
    expect(() => previewHostOf("*.example.com", null)).toThrow("--public-host")
  })
})

describe("a preview that has to share Rove's address", () => {
  async function shared() {
    const [a, b] = [devServer("a"), devServer("b")]
    const page = "https://rove.example.com"
    const { bridge, localProxy, call } = await rove({}, { publicHost: "rove.example.com" }, page)
    const http = bridge.url.replace("ws:", "http:").replace(/\/$/, "")
    const { result } = await call("browser.proxyGrant", { port: a.port, own: true })
    const { basePath, sealed, roveAt } = result as { basePath: string; sealed?: boolean; roveAt?: number }
    return { a, b, http, localProxy, basePath, sealed, roveAt }
  }

  test("every answer is sandboxed, sets no cookie, and is readable by the sandboxed page only", async () => {
    const { a, http, basePath, sealed, roveAt } = await shared()
    expect(roveAt).toBe(Number(new URL(http).port))
    expect(sealed).toBe(true)
    for (const path of ["", "login"]) {
      const res = await fetch(`${http}${basePath}${path}`, { headers: { Origin: "null", Cookie: "rove_session=x" } })
      const policy = res.headers.get("content-security-policy") ?? ""
      expect(policy).toStartWith("sandbox allow-scripts ")
      expect(policy).not.toMatch(/allow-same-origin|allow-top-navigation|escape-sandbox/)
      expect(res.headers.get("access-control-allow-origin")).toBe("null")
      expect(res.headers.getSetCookie()).toEqual([])
    }
    expect(a.asked.join()).not.toContain("rove_session")
    const html = await (await fetch(`${http}${basePath}`)).text()
    expect(html).toContain(`href="${basePath}x"`)
    expect(html).not.toContain("<meta")
    expect((await fetch(`${http}${basePath}`, { headers: { Origin: "https://evil.example" } })).status).toBe(403)

    const rooted = await fetch(`${http}/src/app.js?v=1`, {
      headers: { Origin: "null", Referer: `${http}${basePath}main.js` },
      redirect: "manual",
    })
    expect(rooted.status).toBe(307)
    expect(rooted.headers.get("location")).toBe(`${basePath}src/app.js?v=1`)
    expect(rooted.headers.get("access-control-allow-origin")).toBe("null")

    const before = a.asked.length
    const preflight = await fetch(`${http}${basePath}api`, {
      method: "OPTIONS",
      headers: {
        Origin: "null",
        "Access-Control-Request-Method": "PUT",
        "Access-Control-Request-Headers": "content-type",
      },
    })
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get("access-control-allow-methods")).toBe("PUT")
    expect(preflight.headers.get("access-control-allow-headers")).toBe("content-type")
    expect(a.asked.length).toBe(before)
  })

  test("a dev server is told only of its own pages as the referrer", async () => {
    const { http, localProxy, basePath } = await shared()
    const heard: (string | null)[] = []
    const dev = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch(req) {
        heard.push(req.headers.get("referer"))
        return new Response("ok")
      },
    })
    cleanup.push(() => void dev.stop(true))
    const own = localProxy.grant(OWNER, dev.port as number).basePath
    for (const path of [`${own}main.js?v=1`, `${basePath}main.js`, "/?task=one"]) {
      const res = await fetch(`${http}${own}x`, { headers: { Origin: "null", Referer: `${http}${path}` } })
      expect(res.status).toBe(200)
    }
    expect(heard).toEqual([`http://localhost:${dev.port}/main.js?v=1`, null, null])
  })

  test("its grant opens one port only and stops at once when the credential is revoked", async () => {
    const { a, b, http, localProxy, basePath } = await shared()
    for (const path of [`//localhost:${b.port}/`, `http://localhost:${b.port}/`, "../../__port/x/", "%2e%2e/"])
      await fetch(`${http}${basePath}${path}`)
    expect(b.asked).toEqual([])
    expect(a.asked.length).toBeGreaterThan(0)

    const live = new WebSocket(`${http.replace("http", "ws")}${basePath}ws`, {
      headers: { Origin: "null" },
    } as unknown as string[])
    const dropped = new Promise((resolve) => {
      live.onclose = resolve
    })
    live.onopen = () => live.send("hi")
    await new Promise((resolve) => {
      live.onmessage = resolve
    })
    localProxy.revokeCredential(OWNER)
    await dropped
    const before = a.asked.length
    expect((await fetch(`${http}${basePath}`)).status).toBe(401)
    expect(a.asked.length).toBe(before)
  })
})

test("a page's service worker loads where the preview has its own address, not where it shares Rove's", async () => {
  const dev = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () => new Response("", { headers: { "Content-Type": "text/javascript", "Service-Worker-Allowed": "/" } }),
  })
  cleanup.push(() => void dev.stop(true))
  const { enter, localProxy, bridge } = await rove()
  const { origin, pass } = await enter(dev.port as number)
  const { basePath } = localProxy.grant(OWNER, dev.port as number)
  const underRove = `${bridge.url.replace("ws:", "http:").replace(/\/$/, "")}${basePath}`
  for (const [at, headers, script, reach] of [
    [`${origin}/`, { Cookie: pass, Referer: `${origin}/` }, 200, "/"],
    [underRove, { Origin: "null" }, 403, null],
  ] as const) {
    const worker = await fetch(`${at}worker.js`, { headers: { ...headers, "Service-Worker": "script" } })
    expect(worker.status, at).toBe(script)
    expect(worker.headers.get("service-worker-allowed"), at).toBe(reach)
    const plain = await fetch(`${at}main.js`, { headers })
    expect(plain.status, at).toBe(200)
    expect(plain.headers.get("service-worker-allowed"), at).toBe(reach)
  }
})

test("a page load that the page's own service worker passes on opens the preview", async () => {
  const dev = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("dev") })
  cleanup.push(() => void dev.stop(true))
  const { enter, page } = await rove()
  const { origin, pass } = await enter(dev.port as number)
  const passedOn = {
    Accept: "text/html",
    Referer: `${page}/`,
    "Sec-Fetch-Dest": "empty",
    "Sec-Fetch-Site": "same-site",
  }
  const open = (headers: Record<string, string>) => fetch(`${origin}/`, { headers: { ...passedOn, ...headers } })
  const entry = await open({ "Sec-Fetch-Mode": "navigate" })
  expect(entry.headers.get("content-type")).toContain("text/html")
  expect(await (await open({ "Sec-Fetch-Mode": "navigate", Cookie: pass })).text()).toBe("dev")
  expect((await open({ "Sec-Fetch-Mode": "cors", Cookie: pass })).status).toBe(403)
})
