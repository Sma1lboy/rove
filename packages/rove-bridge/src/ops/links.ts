import { lookup } from "node:dns/promises"
import { isIP } from "node:net"
import { refusedAddress } from "@sma1lboy/rove-daemon/daemon/frame-check"
import { BridgeError } from "../protocol.ts"
import type { OpTable } from "./types.ts"

const READ_MAX = 512 * 1024
const TITLE_MAX = 200
const MAX_HOPS = 5

export interface PublicFetchDeps {
  readonly resolve: (host: string) => Promise<readonly string[]>
  readonly fetch: (url: URL, init: RequestInit) => Promise<Response>
}

const NET: PublicFetchDeps = {
  resolve: async (host) => (await lookup(host, { all: true })).map((a) => a.address),
  fetch: (url, init) => fetch(url, init),
}

export async function publicFetch(start: URL, init: RequestInit, deps: PublicFetchDeps = NET): Promise<Response> {
  let url = start
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    if (!/^https?:$/.test(url.protocol)) throw new BridgeError("BAD_ARGS", "only public http(s) links are previewed")
    const host = url.hostname.replace(/^\[|\]$/g, "")
    const addresses = isIP(host) ? [host] : await deps.resolve(host).catch(() => [])
    if (addresses.length === 0 || addresses.some((ip) => refusedAddress(ip) !== null)) {
      throw new BridgeError("BAD_ARGS", "only public http(s) links are previewed")
    }
    const res = await deps.fetch(url, { ...init, redirect: "manual" })
    const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null
    if (!next) return res
    void res.body?.cancel()
    url = new URL(next, url)
  }
  throw new BridgeError("FETCH_FAILED", `too many redirects from ${start.host}`)
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }

export function decodeEntities(text: string): string {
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
    const res = await publicFetch(new URL(href), { signal: AbortSignal.timeout(4000) })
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
      const res = await publicFetch(url, {
        signal: AbortSignal.timeout(6000),
        headers: { "user-agent": "Mozilla/5.0 (compatible; Rove link preview)", accept: "text/html" },
      }).catch((err) => {
        if (err instanceof BridgeError) throw err
        throw new BridgeError("FETCH_FAILED", `could not reach ${url.host}`)
      })
      const html = (res.headers.get("content-type") ?? "").includes("html") ? await readCapped(res) : ""
      const head = readHead(html, new URL(res.url || url.href))
      return { title: res.ok ? head.title : "", icon: await iconData(head.icon) }
    },
  },
}
