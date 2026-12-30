import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync } from "node:fs"
import { hostname, networkInterfaces, tmpdir } from "node:os"
import { join } from "node:path"
import { isPrivateV4 } from "@sma1lboy/rove-core/lib/pure/preview/lan-address.ts"
import { lanIps } from "@sma1lboy/rove-core/machines/ports/lan-lookup.ts"
import { LocalPortProxy } from "../src/transport/local-proxy.ts"
import { type PreviewProof, previewLabel } from "../src/transport/preview/relay-previews.ts"
import { cleanUp, connect as enterRoom, parts, setup } from "./guest-harness.ts"
import { AUTH, TOKEN, connect, start, stopServers } from "./server-harness.ts"

const LAN = Object.values(networkInterfaces())
  .flat()
  .find((a) => a && !a.internal && isPrivateV4(a.address))?.address
const ROVE = "https://rove.example.com"
const cleanup: Array<() => void> = []
afterEach(() => {
  for (const fn of cleanup.splice(0)) fn()
  cleanUp()
  stopServers()
})

let n = 0
async function named(ip: string): Promise<string> {
  const name = `rove-test-${process.pid}-${++n}.local`
  await lanIps(name, async () => [ip])
  return name
}

function site(address: string, tls?: { key: string; cert: string }) {
  const asked: string[] = []
  const server = Bun.serve({
    port: 0,
    hostname: address,
    ...(tls ? { tls } : {}),
    fetch(req, srv) {
      const { pathname } = new URL(req.url)
      const [host, cookie] = [req.headers.get("host") ?? "", req.headers.get("cookie") ?? "none"]
      asked.push(`${req.method} ${pathname}`)
      if (pathname === "/ws" && srv.upgrade(req)) return undefined
      if (pathname === "/login")
        return new Response("in", { headers: { "Set-Cookie": `who=${host.split(":")[0]}; Path=/` } })
      if (pathname === "/away")
        return new Response(null, { status: 302, headers: { Location: "http://169.254.169.254/latest" } })
      if (pathname === "/home")
        return new Response(null, { status: 302, headers: { Location: `${tls ? "https" : "http"}://${host}/in` } })
      if (pathname === "/page")
        return new Response(
          `<head></head><a href="http://${host}/x">x</a><a href="http://localhost:${srv.port}/y">y</a>`,
          {
            headers: { "Content-Type": "text/html" },
          },
        )
      return Response.json({ host, cookie, origin: req.headers.get("origin"), referer: req.headers.get("referer") })
    },
    websocket: { message: (ws, said) => void ws.send(`said:${said}`) },
  })
  cleanup.push(() => void server.stop(true))
  return { port: server.port as number, asked }
}

interface Address {
  readonly host?: string
  readonly port: number
  readonly tls?: boolean
}

async function rove() {
  const localProxy = new LocalPortProxy({ preview: { host: "preview-*.example.com" } })
  const bridge = start({ localProxy, publicHost: "rove.example.com" })
  const http = bridge.url.replace("ws:", "http:").replace(/\/$/, "")
  const { ws, call } = await connect(bridge.url, { ...AUTH, Origin: ROVE })
  cleanup.push(() => ws.close())
  const refusal = async (at: Address) => (await call("browser.proxyGrant", { ...at, own: true })).error?.code
  const enter = async (at: Address) => {
    const reply = await call("browser.proxyGrant", { ...at, own: true })
    if (!reply.ok) throw new Error(reply.error?.code)
    const { origin, ticket } = reply.result as { origin: string; ticket: string }
    const Host = new URL(origin).host
    const opened = await fetch(`${http}/__rove/open`, {
      method: "POST",
      body: ticket,
      headers: { Host, Origin: origin },
    })
    const Cookie = opened.headers.getSetCookie()[0]?.split(";")[0] ?? ""
    const headers = { Host, Cookie, Referer: `${origin}/from` }
    const get = (path: string, more: RequestInit = {}) =>
      fetch(`${http}${path}`, { redirect: "manual", ...more, headers: { ...headers, ...(more.headers as object) } })
    return { origin, headers, get }
  }
  return { localProxy, http, call, refusal, enter, port: Number(new URL(http).port) }
}

test("only this computer and its private network can be asked for", async () => {
  const { refusal } = await rove()
  for (const host of [
    "169.254.169.254",
    "0xa9fea9fe",
    "2852039166",
    "169.254.1.1",
    "8.8.8.8",
    "172.32.0.1",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.251",
    "255.255.255.255",
    "::1",
    "[fe80::1]",
    "[::ffff:192.168.1.1]",
    "example.com",
    "local",
    "nas.local.example.com",
    "nas.local.",
    "user@192.168.1.1",
    "192.168.1.1/x?",
    "192.168.1.1:80",
  ])
    expect(await refusal({ host, port: 8080 }), host).toEqual(expect.stringMatching(/^(ADDRESS_REFUSED|BAD_ARGS)$/))
})

test("a name that leads anywhere but the private network is refused", async () => {
  const { refusal } = await rove()
  for (const ip of ["169.254.169.254", "8.8.8.8", "0.0.0.0", "100.64.0.1"]) {
    const name = `rove-test-${process.pid}-${++n}.local`
    await expect(
      lanIps(name, async () => [ip]),
      ip,
    ).rejects.toThrow("not found on this computer's network")
  }
  const mixed = `rove-test-${process.pid}-${++n}.local`
  expect(await lanIps(mixed, async () => ["169.254.169.254", "127.0.0.1", "8.8.8.8", "10.0.0.7"])).toEqual([
    "10.0.0.7",
    "127.0.0.1",
  ])
  expect(await refusal({ host: `rove-gone-${process.pid}.local`, port: 8080 })).toBe("ADDRESS_UNKNOWN")
}, 20_000)

describe.if(LAN !== undefined)("a page on the network", () => {
  const lan = LAN ?? ""
  let dev: ReturnType<typeof site>
  beforeEach(() => {
    dev = site(lan)
  })

  test("is asked under its own address, for pages, forms, redirects and sockets", async () => {
    const { enter, http } = await rove()
    const page = await enter({ host: lan, port: dev.port })
    const own = `http://${lan}:${dev.port}`
    expect(page.origin).toMatch(new RegExp(`^https://preview-${dev.port}-[0-9a-z]+\\.example\\.com$`))
    expect(await (await page.get("/me")).json()).toEqual({
      host: `${lan}:${dev.port}`,
      cookie: "none",
      origin: null,
      referer: `${own}/from`,
    })
    const sent = await page.get("/form", { method: "POST", body: "a=1", headers: { Origin: page.origin } })
    expect(await sent.json()).toMatchObject({ origin: own })
    expect((await page.get("/home")).headers.get("location")).toBe("/in")
    const html = await (await page.get("/page")).text()
    expect(html).toContain(`<a href="${page.origin}/x">`)
    expect(html).toContain(`<a href="http://localhost:${dev.port}/y">`)
    const said = await new Promise((resolve) => {
      const ws = new WebSocket(`${http.replace("http", "ws")}/ws`, {
        headers: { Host: page.headers.Host, Cookie: page.headers.Cookie, Origin: page.origin },
      } as unknown as string[])
      ws.onopen = () => ws.send("hi")
      ws.onmessage = (e) => resolve(e.data)
      ws.onerror = () => resolve("refused")
    })
    expect(said).toBe("said:hi")
  })

  test("two hosts on one port share neither address nor cookies nor pass, and localhost is a third", async () => {
    const { enter } = await rove()
    const [byIp, byName] = [{ host: lan }, { host: await named(lan) }].map((at) => ({ ...at, port: dev.port }))
    const here = await enter({ port: site("127.0.0.1").port })
    const [one, two] = [await enter(byIp as Address), await enter(byName as Address)]
    expect(new Set([one.origin, two.origin, here.origin]).size).toBe(3)
    await one.get("/login")
    expect(await (await one.get("/me")).json()).toMatchObject({ cookie: `who=${lan}` })
    expect(await (await two.get("/me")).json()).toMatchObject({ cookie: "none", host: `${byName?.host}:${dev.port}` })
    expect((await two.get("/me", { headers: { Cookie: one.headers.Cookie } })).status).toBe(401)
  })

  test("a name for this computer finds a page on any of its addresses, whichever the name was answered with", async () => {
    const { enter } = await rove()
    const page = await enter({ host: await named("127.0.0.1"), port: dev.port })
    expect((await page.get("/me")).status).toBe(200)
    const here = await enter({ host: await named(lan), port: site("127.0.0.1").port })
    expect((await here.get("/me")).status).toBe(200)
  })

  test("Rove's own port stays closed however this computer is written, also when it opened later", async () => {
    const { refusal, enter, localProxy, port } = await rove()
    const [a = 0, b = 0, c = 0, d = 0] = lan.split(".").map(Number)
    const number = ((a * 256 + b) * 256 + c) * 256 + d
    const spelled = [lan, String(number), `0x${number.toString(16)}`, `${a}.${b}.${c * 256 + d}`, await named(lan)]
    const names = [...spelled, await named("127.0.0.1"), hostname(), "127.0.0.1", "127.1", "localhost", undefined]
    for (const host of names) expect(await refusal({ ...(host ? { host } : {}), port }), host).toBe("PORT_BLOCKED")
    for (const host of [lan, "localhost"]) expect(await refusal({ host, port, tls: true }), host).toBe("PORT_BLOCKED")

    const open = [await enter({ host: lan, port: dev.port }), await enter({ host: await named(lan), port: dev.port })]
    localProxy.blockPort(dev.port)
    dev.asked.length = 0
    for (const page of open) expect((await page.get("/me")).status).toBeGreaterThanOrEqual(400)
    expect(dev.asked).toEqual([])
  })

  test("a redirect off the network is handed to the browser, never followed here", async () => {
    const { enter } = await rove()
    const away = await (await enter({ host: lan, port: dev.port })).get("/away")
    expect(away.status).toBe(302)
    expect(away.headers.get("location")).toBe("http://169.254.169.254/latest")
    expect(dev.asked).toEqual(["GET /away"])
  })

  test("a page that leads elsewhere says so to the panel; its own requests and its own redirects are left alone", async () => {
    const { enter } = await rove()
    const page = await enter({ host: lan, port: dev.port })
    const headers = { Accept: "text/html" }
    const away = await page.get("/away", { headers })
    expect(away.status).toBe(200)
    expect(away.headers.get("location")).toBeNull()
    expect(away.headers.get("content-security-policy")).toContain(`frame-ancestors 'self' ${ROVE}`)
    expect(await away.text()).toContain('leave("http://169.254.169.254/latest"')
    expect((await page.get("/home", { headers })).headers.get("location")).toBe("/in")
    expect((await page.get("/away", { headers: { ...headers, "Sec-Fetch-Dest": "empty" } })).status).toBe(302)
    expect(dev.asked).toEqual(["GET /away", "GET /home", "GET /away"])
  })

  test("https with a certificate of its own opens, and is another place than http", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-lan-tls-"))
    const [key, cert] = [join(dir, "key.pem"), join(dir, "cert.pem")]
    const args = [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "2",
      "-subj",
      "/CN=nas",
      "-keyout",
      key,
      "-out",
      cert,
    ]
    execFileSync("openssl", args, { stdio: "ignore" })
    const tls = { key: readFileSync(key, "utf8"), cert: readFileSync(cert, "utf8") }
    const { enter } = await rove()
    for (const [address, host] of [
      [lan, lan],
      [lan, await named(lan)],
      ["127.0.0.1", "localhost"],
    ] as const) {
      const { port } = site(address, tls)
      const page = await enter({ host, port, tls: true })
      expect(await (await page.get("/me")).json(), host).toMatchObject({ host: `${host}:${port}` })
      expect((await page.get("/home")).headers.get("location"), host).toBe("/in")
    }
    const both = [await enter({ host: lan, port: dev.port }), await enter({ host: lan, port: dev.port, tls: true })]
    expect(both[0]?.origin).not.toBe(both[1]?.origin)
  })

  test("over the relay each host has a name of its own, which the deployed preview page can check", async () => {
    const keyPath = join(mkdtempSync(join(tmpdir(), "rove-lan-key-")), "key.json")
    const relayPreview = { host: "*.previews.example.net", keyPath, relay: () => "https://relay.example.com" }
    const bridge = start({ localProxy: new LocalPortProxy({ relayPreview }), tokenInQuery: true })
    const { ws, call } = await connect(`${bridge.url}?token=${TOKEN}`, AUTH)
    cleanup.push(() => ws.close())
    const outers = new Set<string>()
    for (const host of [lan, await named(lan), "localhost"]) {
      const at = { host, port: dev.port }
      const { outer, basePath } = (await call("browser.proxyGrant", { ...at, own: true })).result as {
        outer: string
        basePath: string
      }
      const proof = (await call("browser.previewProof", { ...at, nonce: "0".repeat(32) })).result as PreviewProof
      expect(Number.isSafeInteger(proof.port)).toBe(true)
      expect(outer).toBe(`https://${previewLabel(proof.key, proof.port)}.previews.example.net`)
      outers.add(outer)
      const res = await fetch(`${bridge.url.replace("ws:", "http:").replace(/\/$/, "")}${basePath}me`)
      if (host !== "localhost") expect(await res.json()).toMatchObject({ host: `${host}:${dev.port}` })
    }
    expect(outers.size).toBe(3)
  })

  test("a guest reaches none of it, by request, by a live grant or by a preview's name", async () => {
    const { localProxy, enter } = await rove()
    const page = await enter({ host: lan, port: dev.port })
    const { basePath } = localProxy.grant("shared", dev.port)
    const { make, ports } = setup()
    const link = parts((await make().share("t1")).link)
    const [port, token] = [ports.get(link.get("code") ?? "") ?? 0, link.get("token") ?? ""]
    const guest = enterRoom(port, token)
    await guest.opened
    for (const op of ["browser.proxyGrant", "browser.previewProof", "browser.portState"])
      expect((await guest.request(op, { host: lan, port: dev.port, own: true })).error?.code, op).toBe("FORBIDDEN")
    for (const [path, headers] of [
      [`${basePath}me`, {}],
      [`${basePath}me?token=${token}`, {}],
      ["/me", page.headers],
    ] as const)
      expect((await fetch(`http://127.0.0.1:${port}${path}`, { headers })).status).toBeGreaterThanOrEqual(400)
    expect(dev.asked).toEqual([])
  })
})
