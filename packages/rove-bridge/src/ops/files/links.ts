import { lookup } from "node:dns/promises"
import { request as httpRequest } from "node:http"
import { request as httpsRequest } from "node:https"
import { isIP } from "node:net"
import { Readable } from "node:stream"
import { refusedAddress } from "@sma1lboy/rove-daemon/daemon/infra/frame-check.ts"
import { BridgeError } from "../../transport/protocol.ts"
import type { OpTable } from "../types.ts"

const READ_MAX = 512 * 1024
const TITLE_MAX = 200
const MAX_HOPS = 5
const BODYLESS = new Set([204, 205, 304])

interface PublicFetchInit {
  readonly signal?: AbortSignal
  readonly headers?: Record<string, string>
}

interface PublicFetchDeps {
  readonly resolve: (host: string) => Promise<readonly string[]>
  readonly request: (url: URL, init: PublicFetchInit, addresses: readonly string[]) => Promise<Response>
}

type LookupDone = (err: null, address: string | { address: string; family: number }[], family?: number) => void

function requestPinned(url: URL, init: PublicFetchInit, addresses: readonly string[]): Promise<Response> {
  const { promise, resolve, reject } = Promise.withResolvers<Response>()
  const vetted = addresses.map((address) => ({ address, family: isIP(address) }))
  const req = (url.protocol === "https:" ? httpsRequest : httpRequest)(
    url,
    {
      agent: false,
      headers: init.headers,
      lookup: (_host: string, opts: { all?: boolean }, done: LookupDone) =>
        opts?.all ? done(null, vetted) : done(null, vetted[0]?.address ?? "", vetted[0]?.family),
    } as never,
    (res) => {
      const status = res.statusCode ?? 502
      const headers = new Headers()
      for (const [name, value] of Object.entries(res.headers)) headers.set(name, [value].flat().join(", "))
      const bodyless = BODYLESS.has(status)
      if (bodyless) res.resume()
      resolve(new Response(bodyless ? null : (Readable.toWeb(res) as unknown as ReadableStream), { status, headers }))
    },
  )
  init.signal?.addEventListener("abort", () => req.destroy(new Error("timed out")), { once: true })
  req.on("error", reject)
  req.end()
  return promise
}

const NET: PublicFetchDeps = {
  resolve: async (host) => (await lookup(host, { all: true })).map((a) => a.address),
  request: requestPinned,
}

export async function publicFetch(
  start: URL,
  init: PublicFetchInit,
  deps: PublicFetchDeps = NET,
): Promise<{ res: Response; url: URL }> {
  let url = start
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    if (!/^https?:$/.test(url.protocol)) throw new BridgeError("BAD_ARGS", "only public http(s) links are previewed")
    const host = url.hostname.replace(/^\[|\]$/g, "")
    const addresses = isIP(host) ? [host] : await deps.resolve(host).catch(() => [])
    if (addresses.length === 0 || addresses.some((ip) => refusedAddress(ip) !== null)) {
      throw new BridgeError("BAD_ARGS", "only public http(s) links are previewed")
    }
    const res = await deps.request(url, init, addresses)
    const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null
    if (!next) return { res, url }
    void res.body?.cancel()
    url = new URL(next, url)
  }
  throw new BridgeError("FETCH_FAILED", `too many redirects from ${start.host}`)
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }

function decodeEntities(text: string): string {
  return text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, code: string) => {
    if (code[0] !== "#") return ENTITIES[code.toLowerCase()] ?? whole
    const n = code[1] === "x" || code[1] === "X" ? Number.parseInt(code.slice(2), 16) : Number(code.slice(1))
    return Number.isFinite(n) ? String.fromCodePoint(n) : whole
  })
}

export function readHead(html: string, base: URL): { title: string; icon: string } {
  const raw =
    /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ??
    /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']*)["']/i.exec(html)?.[1] ??
    ""
  const title = decodeEntities(raw).replace(/\s+/g, " ").trim().slice(0, TITLE_MAX)
  const links = html.match(/<link[^>]+rel=["'][^"']*\bicon["'][^>]*>/gi) ?? []
  const link = links.find((tag) => !/\.svg|svg\+xml|mask-icon|fluid-icon|apple-touch/i.test(tag)) ?? links[0]
  const href = link && /href=["']([^"']+)["']/i.exec(link)?.[1]
  return { title, icon: new URL(href ? decodeEntities(href) : "/favicon.ico", base).href }
}

async function readCapped(res: Response): Promise<string> {
  const reader = res.body?.getReader()
  if (!reader) return ""
  const chunks: Uint8Array[] = []
  let size = 0
  while (size < READ_MAX) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    size += value.length
  }
  void reader.cancel()
  return new TextDecoder().decode(Buffer.concat(chunks))
}

const ICON_MAX = 64 * 1024

async function iconData(href: string): Promise<string> {
  try {
    const { res } = await publicFetch(new URL(href), { signal: AbortSignal.timeout(4000) })
    const type = res.headers.get("content-type") ?? ""
    if (!res.ok || !type.startsWith("image/")) return ""
    const bytes = Buffer.from(await res.arrayBuffer())
    return bytes.length > ICON_MAX ? "" : `data:${type.split(";")[0]};base64,${bytes.toString("base64")}`
  } catch {
    return ""
  }
}

export const linkOps: OpTable = {
  "link.preview": {
    kind: "read",
    destructive: false,
    wraps: "fetch of a public http(s) page (its <title> and icon as a data: URL, for a link badge)",
    async run(a) {
      let url: URL
      try {
        url = new URL(String(a.url))
      } catch {
        throw new BridgeError("BAD_ARGS", "url is not a URL")
      }
      const { res, url: landed } = await publicFetch(url, {
        signal: AbortSignal.timeout(6000),
        headers: { "user-agent": "Mozilla/5.0 (compatible; Rove link preview)", accept: "text/html" },
      }).catch((err) => {
        if (err instanceof BridgeError) throw err
        throw new BridgeError("FETCH_FAILED", `could not reach ${url.host}`)
      })
      const html = (res.headers.get("content-type") ?? "").includes("html") ? await readCapped(res) : ""
      const head = readHead(html, landed)
      return { title: res.ok ? head.title : "", icon: await iconData(head.icon) }
    },
  },
}
