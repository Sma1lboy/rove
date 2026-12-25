import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DEFAULT_RELAY_SERVER, relayPreviewHostOf } from "../src/cli-args.ts"
import { LocalPortProxy } from "../src/transport/local-proxy.ts"
import { type PreviewProof, previewLabel } from "../src/transport/preview/relay-previews.ts"
import { sharedCredential } from "../src/transport/push.ts"
import { AUTH, TOKEN, connect, start, stopServers } from "./server-harness.ts"

const RELAY = "https://relay.example.com"
const NONCE = "0123456789abcdef0123456789abcdef"
const cleanup: Array<() => void> = []
afterEach(() => {
  for (const fn of cleanup.splice(0)) fn()
  stopServers()
})

function devServer() {
  const asked: string[] = []
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(req) {
      const { pathname } = new URL(req.url)
      asked.push(`${req.method} ${pathname} ${req.headers.get("cookie") ?? ""}`.trim())
      if (pathname === "/login") {
        const headers = new Headers({ "X-Rove-Cookies": "forged" })
        headers.append("Set-Cookie", "session=s3cret; HttpOnly; Path=/")
        headers.append("Set-Cookie", "theme=dark; Path=/")
        return new Response("in", { headers })
      }
      return new Response("<head></head>page", { headers: { "Content-Type": "text/html" } })
    },
  })
  cleanup.push(() => void server.stop(true))
  return { port: server.port as number, asked }
}

async function overRelay(host: string | null = "*.previews.example.net", relay = RELAY) {
  const keyPath = join(mkdtempSync(join(tmpdir(), "rove-preview-key-")), "preview-key.json")
  const localProxy = new LocalPortProxy({ relayPreview: { host, keyPath, relay: () => relay } })
  const open = async (tokenInQuery: boolean) => {
    const bridge = start({ localProxy, ...(tokenInQuery ? { tokenInQuery } : {}) })
    const at = tokenInQuery ? `${bridge.url}?token=${TOKEN}` : bridge.url
    const http = bridge.url.replace("ws:", "http:").replace(/\/$/, "")
    const { ws, call } = await connect(at, { ...AUTH, Origin: http })
    cleanup.push(() => ws.close())
    return { http, call }
  }
  return { localProxy, keyPath, open }
}

async function proven(proof: PreviewProof, nonce: string, parent: string): Promise<boolean> {
  const algorithm = { name: "ECDSA", namedCurve: "P-256" }
  const key = await crypto.subtle.importKey("raw", Buffer.from(proof.key, "base64url"), algorithm, false, ["verify"])
  return crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    Buffer.from(proof.signature, "base64url"),
    new TextEncoder().encode(`rove-preview\n${nonce}\n${proof.port}\n${parent}`),
  )
}

describe("a preview over the relay", () => {
  test("its name follows from the computer's key and the port, and the proof names the relay the computer uses", async () => {
    const { open, keyPath } = await overRelay()
    const { call } = await open(true)
    const { port } = devServer()
    const { outer } = (await call("browser.proxyGrant", { port, own: true })).result as { outer: string }
    const claimed = { port, nonce: NONCE, parent: "https://evil.example", origin: "https://evil.example" }
    const proof = (await call("browser.previewProof", claimed)).result as PreviewProof
    expect(outer).toBe(`https://${previewLabel(proof.key, port)}.previews.example.net`)
    expect(previewLabel(proof.key, port + 1)).not.toBe(previewLabel(proof.key, port))
    expect(proof.parent).toBe(RELAY)
    expect(await proven(proof, NONCE, RELAY)).toBe(true)
    expect(await proven(proof, NONCE, "https://evil.example")).toBe(false)
    expect(await proven({ ...proof, port: port + 1 }, NONCE, RELAY)).toBe(false)
    expect(await proven(proof, NONCE.replace("0", "1"), RELAY)).toBe(false)
    expect((await call("browser.previewProof", { port, nonce: `${NONCE}\n1` })).error?.code).toBe("BAD_ARGS")
    expect(statSync(keyPath).mode & 0o777).toBe(0o600)
  })

  test("its path works through the relay only, for one port, and stops at once when the credential is revoked", async () => {
    const { open, localProxy } = await overRelay()
    const [relayed, direct] = [await open(true), await open(false)]
    const dev = devServer()
    const { basePath } = (await relayed.call("browser.proxyGrant", { port: dev.port, own: true })).result as {
      basePath: string
    }
    expect((await fetch(`${direct.http}${basePath}`)).status).toBe(403)
    expect(dev.asked).toEqual([])
    const page = await fetch(`${relayed.http}${basePath}`)
    expect(page.headers.get("content-security-policy")).toBe(`frame-ancestors 'self' ${RELAY}`)
    expect(await page.text()).not.toContain(basePath)
    localProxy.revokeCredential(sharedCredential(TOKEN))
    expect((await fetch(`${relayed.http}${basePath}`)).status).toBe(401)
    expect(dev.asked).toEqual(["GET /"])
  })

  test("the page is told its plain cookies only, and what it writes reaches the dev server", async () => {
    const { open } = await overRelay()
    const { http, call } = await open(true)
    const dev = devServer()
    const { basePath } = (await call("browser.proxyGrant", { port: dev.port, own: true })).result as {
      basePath: string
    }
    const told = (res: Response) => decodeURIComponent(res.headers.get("x-rove-cookies")?.split(" ")[1] ?? "?")
    const login = await fetch(`${http}${basePath}login`)
    expect(login.headers.getSetCookie()).toEqual([])
    expect(told(login)).toBe("theme=dark")
    const wrote = await fetch(`${http}${basePath}__rove/cookie?path=/`, { method: "POST", body: "note=mine; path=/" })
    expect(told(wrote)).toBe("theme=dark; note=mine")
    await fetch(`${http}${basePath}`)
    expect(dev.asked.at(-1)).toBe("GET / session=s3cret; theme=dark; note=mine")
  })

  test("Rove's hosted relay has an address by default, and another relay only once one is set", async () => {
    const { port } = devServer()
    const offers = async (host: string | null, relay: string, tokenInQuery = true) => {
      const { call } = await (await overRelay(host, relay)).open(tokenInQuery)
      const { relayPreviews } = (await call("hello", {})).result as { relayPreviews: boolean }
      const { outer } = ((await call("browser.proxyGrant", { port, own: true })).result ?? {}) as { outer?: string }
      return [relayPreviews, outer?.replace(/[0-9a-f]{32}/, "*") ?? null]
    }
    expect(await offers(null, DEFAULT_RELAY_SERVER)).toEqual([true, "https://*.preview.rove.run"])
    expect(await offers("*.previews.example.net", DEFAULT_RELAY_SERVER)).toEqual([
      true,
      "https://*.previews.example.net",
    ])
    expect(await offers(null, RELAY)).toEqual([false, null])
  })

  test("without a preview address nothing opens; the iPhone app keeps its own way", async () => {
    const { open } = await overRelay(null)
    const { call } = await open(true)
    const { port } = devServer()
    expect((await call("browser.proxyGrant", { port, own: true })).error?.code).toBe("PREVIEW_OFF")
    const app = (await call("browser.proxyGrant", { port, own: false })).result as Record<string, unknown>
    expect(String(app.basePath)).toStartWith("/__port/")
    expect(app.outer).toBeUndefined()
  })

  test("the address must be a wildcard on a domain apart from the relay's", () => {
    expect(relayPreviewHostOf("*.Previews.example.net", RELAY)).toBe("*.previews.example.net")
    for (const bad of ["*.example.com", "*.p.example.com", "previews.example.net", "p-*.example.net", "*.net", "*"])
      expect(() => relayPreviewHostOf(bad, RELAY)).toThrow("--relay-preview-host")
  })
})
