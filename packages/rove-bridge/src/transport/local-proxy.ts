import { randomBytes } from "node:crypto"
import { join } from "node:path"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import type { ServerWebSocket } from "bun"
import { browserOriginAllowed } from "../auth/auth.ts"
import { LocalCookieJar, stripClientSetCookie } from "./local-proxy-cookies.ts"
import {
  PROXY_PATH_PREFIX,
  isConnectionRefused,
  parseProxyPath,
  rewriteLocation,
  rewriteReferer,
} from "./local-proxy-paths.ts"
import { PROXY_MAX_RELAY_FRAME_BYTES, buildLocalProxyShim, injectHtmlShim } from "./local-proxy-shim.ts"
import { sseStream } from "./local-proxy-sse.ts"
import { LocalProxySockets, type ProxyWsConn } from "./local-proxy-ws.ts"
import { MediaLinks } from "./media.ts"
import { type FarPorts, PortDown } from "./preview/far-ports.ts"
import { isFar, portAt } from "./preview/place.ts"
import { type PreviewSite, revisionCookie } from "./preview/preview-gate.ts"
import { framedBy, previewHtml, sealedHtml } from "./preview/preview-page.ts"
import { type PreviewOptions, type PreviewTarget, Previews } from "./preview/previews.ts"
import { type RelayPreviewOptions, RelayPreviews, pageWroteCookie, tellPageCookies } from "./preview/relay-previews.ts"
import { seal, sealedPreflight, sealedRedirect } from "./preview/sealed.ts"
import { BridgeError } from "./protocol.ts"

export type { ProxyWsConn } from "./local-proxy-ws.ts"

const DEFAULT_GRANT_TTL_MS = 30 * 60_000
const DEFAULT_SSE_KEEPALIVE_MS = 20_000
const MAX_GRANTS = 128
const HOLD_EVENTS_MS = 25_000
const MAX_DIRECT_BODY_BYTES = 2 * 1024 * 1024

const HOP_BY_HOP_REQ = new Set([
  "host",
  "connection",
  "keep-alive",
  "transfer-encoding",
  "upgrade",
  "te",
  "trailer",
  "proxy-connection",
  "content-length",
  "accept-encoding",
  "cookie",
  "origin",
  "referer",
])

const STRIPPED_RES_HEADERS = new Set([
  "connection",
  "keep-alive",
  "transfer-encoding",
  "set-cookie",
  "x-frame-options",
  "content-security-policy",
  "content-security-policy-report-only",
  "referrer-policy",
  "clear-site-data",
])

const ROVE_OWN_PREFIXES = [
  "/ws",
  "/auth",
  "/login",
  "/logout",
  "/themes/",
  "/sw.js",
  "/relay/",
  "/relay-client/",
  "/assets/",
]

interface ProxyGrant {
  readonly grant: string
  readonly port: number
  readonly basePath: string
}

interface ResolvedProxyTarget {
  readonly grant: string
  readonly place: number
  readonly credential: string
  readonly targetPath: string
}

type HttpTarget = ResolvedProxyTarget | PreviewTarget

const siteOf = (target: HttpTarget) => ("site" in target ? target.site : null)
const prefixOf = (target: HttpTarget): string => ("grant" in target ? `${PROXY_PATH_PREFIX}${target.grant}` : "")

interface GrantRecord {
  readonly grant: string
  readonly place: number
  readonly credential: string
  readonly site?: PreviewSite
  expiresAt: number
}

interface LocalPortProxyOptions {
  readonly blockedPorts?: () => ReadonlySet<number>
  readonly credentialValid?: (credential: string) => boolean
  readonly cookieJarPath?: string
  readonly preview?: PreviewOptions
  readonly relayPreview?: RelayPreviewOptions
  readonly far?: FarPorts
  readonly ttlMs?: number
  readonly keepaliveMs?: number
  readonly now?: () => number
  readonly log?: (line: string) => void
}

export const proxyFiles = (
  dir: string,
  hosts: { readonly previewHost: string | null; readonly relayPreviewHost: string | null },
  relay: () => string | undefined,
): LocalPortProxyOptions => ({
  cookieJarPath: join(dir, "local-proxy-cookies.json"),
  preview: { host: hosts.previewHost, portsPath: join(dir, "preview-ports.json") },
  relayPreview: { host: hosts.relayPreviewHost, keyPath: join(dir, "preview-key.json"), relay },
})

export class LocalPortProxy {
  readonly cookies: LocalCookieJar
  readonly media: MediaLinks
  readonly previews: Previews
  readonly relayPreviews: RelayPreviews
  localhostPort: number | undefined
  private readonly grants = new Map<string, GrantRecord>()
  private readonly byOwnerPort = new Map<string, string>()
  private readonly extraBlockedPorts = new Set<number>()
  private readonly wsProxy: LocalProxySockets
  private readonly ttlMs: number
  private readonly keepaliveMs: number
  private readonly now: () => number

  constructor(private readonly opts: LocalPortProxyOptions = {}) {
    this.ttlMs = opts.ttlMs ?? DEFAULT_GRANT_TTL_MS
    this.keepaliveMs = opts.keepaliveMs ?? DEFAULT_SSE_KEEPALIVE_MS
    this.now = opts.now ?? (() => Date.now())
    this.media = new MediaLinks(opts.credentialValid, this.now)
    this.cookies = new LocalCookieJar(opts.cookieJarPath, this.now)
    this.wsProxy = new LocalProxySockets(this.cookies, this.now, opts.log, opts.far)
    this.relayPreviews = new RelayPreviews(opts.relayPreview)
    this.previews = new Previews({
      ...opts.preview,
      cookies: this.cookies,
      sockets: this.wsProxy,
      blocked: (port) => this.isBlockedPort(port),
      credentialValid: (credential) => {
        if (opts.credentialValid?.(credential) !== false) return true
        this.revokeCredential(credential)
        return false
      },
      refusesSocket: (place) => this.refusesSocket(place),
      http: (req, target) => this.handleHttp(req, target, { relayed: false }),
      now: this.now,
    })
  }

  blockPort(port: number | undefined): void {
    if (typeof port === "number" && Number.isInteger(port) && port > 0) this.extraBlockedPorts.add(port)
  }

  get far(): FarPorts | undefined {
    return this.opts.far
  }

  refusesSocket(place: number): Response | null {
    const down = this.opts.far?.down(place)
    if (!down) return null
    void this.opts.far?.look(place)
    return new Response(`the port is ${down}\n`, { status: 502 })
  }

  private isBlockedPort(port: number): boolean {
    return this.extraBlockedPorts.has(port) || this.opts.blockedPorts?.().has(port) === true || this.previews.owns(port)
  }

  private checkPort(place: number): void {
    const port = portAt(place)
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new BridgeError("BAD_ARGS", "port must be an integer in 1..65535")
    }
    if (this.isBlockedPort(place)) {
      throw new BridgeError("PORT_BLOCKED", `port ${port} belongs to Rove and cannot be proxied`)
    }
  }

  openFor(
    credential: string,
    place: number,
    page: { origin: string | null; own: boolean; relayed: boolean; closed: AbortSignal },
  ) {
    this.checkPort(place)
    if (page.relayed && page.own) {
      const site = this.relayPreviews.siteFor(place)
      return { ...this.grant(credential, place, site), outer: site.own }
    }
    if (page.origin === null || !this.previews.offers(page.origin)) {
      const sealed = page.origin !== null
      return { ...this.grant(credential, place), sealed, ...(sealed ? { roveAt: this.localhostPort } : {}) }
    }
    if (!page.own) throw new BridgeError("CLIENT_OUTDATED", "this page is older than Rove here; reload it")
    return this.previews.grant(credential, place, page.origin, page.closed)
  }

  grant(credential: string, place: number, site?: PreviewSite): ProxyGrant {
    this.checkPort(place)
    this.pruneExpired()
    const ownerKey = `${credential}\0${place}`
    const existingId = this.byOwnerPort.get(ownerKey)
    if (existingId) {
      const existing = this.grants.get(existingId)
      if (existing && existing.site?.own === site?.own && existing.site?.rove === site?.rove) {
        existing.expiresAt = this.now() + this.ttlMs
        return { grant: existing.grant, port: portAt(place), basePath: `${PROXY_PATH_PREFIX}${existing.grant}/` }
      }
      this.byOwnerPort.delete(ownerKey)
    }
    while (this.grants.size >= MAX_GRANTS) {
      const oldest = this.grants.keys().next().value
      if (oldest === undefined) break
      const rec = this.grants.get(oldest)
      this.grants.delete(oldest)
      if (rec) this.byOwnerPort.delete(`${rec.credential}\0${rec.place}`)
    }
    const grant = randomBytes(24).toString("base64url")
    this.grants.set(grant, { grant, place, credential, site, expiresAt: this.now() + this.ttlMs })
    this.byOwnerPort.set(ownerKey, grant)
    return { grant, port: portAt(place), basePath: `${PROXY_PATH_PREFIX}${grant}/` }
  }

  revokeCredential(credential: string): void {
    for (const [id, rec] of [...this.grants.entries()]) {
      if (rec.credential !== credential) continue
      this.grants.delete(id)
      this.byOwnerPort.delete(`${rec.credential}\0${rec.place}`)
    }
    this.media.revokeCredential(credential)
    this.cookies.clearCredential(credential)
    this.previews.revokeCredential(credential)
    this.wsProxy.revokeCredential(credential)
  }

  resolveRequest(
    req: Request,
    opts: { readonly publicHost?: string | null; readonly allowRefererFallback?: boolean; readonly relayed?: boolean },
  ): HttpTarget | Response | null {
    const url = new URL(req.url)
    const direct = parseProxyPath(url.pathname)
    if (direct) {
      return this.verifyGrant(
        req,
        direct.grant,
        `${direct.rest}${url.search}`,
        opts.publicHost ?? null,
        opts.relayed === true,
      )
    }
    if (!opts.allowRefererFallback || ROVE_OWN_PREFIXES.some((p) => url.pathname === p || url.pathname.startsWith(p))) {
      return null
    }
    const referer = req.headers.get("referer")
    if (!referer) return null
    let refUrl: URL
    try {
      refUrl = new URL(referer)
    } catch {
      return null
    }
    if (!browserOriginAllowed(refUrl.origin, req.headers.get("host"), opts.publicHost ?? null)) return null
    const fromRef = parseProxyPath(refUrl.pathname)
    if (!fromRef) return null
    const verified = this.verifyGrant(
      req,
      fromRef.grant,
      `${url.pathname}${url.search}`,
      opts.publicHost ?? null,
      opts.relayed === true,
    )
    if (verified instanceof Response) return null
    return req.method === "GET" ? sealedRedirect(`${prefixOf(verified)}${verified.targetPath}`) : verified
  }

  private verifyGrant(
    req: Request,
    grant: string,
    targetPath: string,
    publicHost: string | null,
    relayed: boolean,
  ): HttpTarget | Response {
    const origin = req.headers.get("origin")
    if (
      !relayed &&
      origin !== null &&
      origin !== "null" &&
      !browserOriginAllowed(origin, req.headers.get("host"), publicHost)
    ) {
      return new Response("forbidden\n", { status: 403 })
    }
    this.pruneExpired()
    const rec = this.grants.get(grant)
    if (!rec) return new Response("proxy session expired\n", { status: 401 })
    if (this.opts.credentialValid && !this.opts.credentialValid(rec.credential)) {
      this.revokeCredential(rec.credential)
      return new Response("unauthorized\n", { status: 401 })
    }
    if (this.isBlockedPort(rec.place)) {
      return new Response("port blocked\n", { status: 403 })
    }
    rec.expiresAt = this.now() + this.ttlMs
    const { place, credential, site } = rec
    if (site) return relayed ? { place, credential, targetPath, site } : new Response("forbidden\n", { status: 403 })
    return { grant, place, credential, targetPath }
  }

  async handleHttp(req: Request, target: HttpTarget, opts: { readonly relayed: boolean }): Promise<Response> {
    const sharesAddress = "grant" in target
    const port = portAt(target.place)
    if (sharesAddress && req.headers.has("service-worker")) {
      return new Response("a preview at Rove's address cannot register a service worker\n", {
        status: 403,
        headers: { "Cache-Control": "no-store" },
      })
    }
    const sealed = sharesAddress && !opts.relayed
    const preflight = sealed ? sealedPreflight(req) : null
    if (preflight) return preflight
    const ownRelayed = opts.relayed && "site" in target
    const written = ownRelayed ? await pageWroteCookie(req, this.cookies, target) : null
    if (written) return written
    const method = req.method.toUpperCase()
    const maxBody = opts.relayed ? PROXY_MAX_RELAY_FRAME_BYTES : MAX_DIRECT_BODY_BYTES
    const contentLength = Number(req.headers.get("content-length") ?? "0")
    if (Number.isFinite(contentLength) && contentLength > maxBody) {
      return new Response("request body exceeds proxy limit\n", { status: 413 })
    }
    let body: Uint8Array | undefined
    if (method !== "GET" && method !== "HEAD") {
      const buf = new Uint8Array(await req.arrayBuffer())
      if (buf.byteLength > maxBody) {
        return new Response("request body exceeds proxy limit\n", { status: 413 })
      }
      if (buf.byteLength > 0) body = buf
    }
    const headers = this.buildUpstreamHeaders(req, target, method, sealed)
    const upstream = await this.fetchUpstream(req, target, { method, headers, body: body as BodyInit | undefined })
    if (!(upstream instanceof Response)) return upstream.failed
    const pathname = new URL(target.targetPath, "http://localhost").pathname
    const setCookies = upstream.headers.getSetCookie()
    this.cookies.store(target.credential, target.place, setCookies, pathname, this.now())

    const resHeaders = new Headers()
    upstream.headers.forEach((value, name) => {
      const lower = name.toLowerCase()
      if (STRIPPED_RES_HEADERS.has(lower)) return
      if (lower === "location") {
        resHeaders.set("location", rewriteLocation(value, prefixOf(target), port))
        return
      }
      resHeaders.append(name, value)
    })
    const site = siteOf(target)
    if (site) {
      resHeaders.set("content-security-policy", framedBy([site.rove]))
      if (setCookies.length > 0 && !ownRelayed)
        resHeaders.append("set-cookie", revisionCookie(site.own, this.cookies.revision()))
    }
    if (sealed) seal(resHeaders)
    if (sharesAddress) resHeaders.delete("service-worker-allowed")
    for (const raw of site || sealed ? [] : setCookies) {
      const clientCookie = stripClientSetCookie(raw)
      if (clientCookie) resHeaders.append("set-cookie", clientCookie)
    }
    resHeaders.set("referrer-policy", "same-origin")

    const contentType = (upstream.headers.get("content-type") ?? "").toLowerCase()
    if (ownRelayed) {
      const from = contentType.includes("text/html") ? null : URL.parse(req.headers.get("referer") ?? "")
      tellPageCookies(resHeaders, this.cookies, target, from?.pathname ?? pathname)
    }
    if (method === "HEAD" || upstream.status === 204 || upstream.status === 304) {
      void upstream.body?.cancel()
      return new Response(null, { status: upstream.status, headers: resHeaders })
    }
    if (contentType.includes("text/html")) {
      const html = await upstream.text()
      const rewritten =
        "site" in target
          ? previewHtml(html, target.site, port, opts.relayed, isFar(target.place))
          : sealed
            ? sealedHtml(html, target.grant, prefixOf(target), port)
            : injectHtmlShim(html, buildLocalProxyShim({ grant: target.grant, port, relayed: true }))
      resHeaders.delete("content-length")
      resHeaders.delete("content-encoding")
      return new Response(rewritten, { status: upstream.status, headers: resHeaders })
    }
    if (contentType.includes("text/event-stream") && upstream.body) {
      resHeaders.set("cache-control", "no-cache, no-transform")
      resHeaders.set("x-accel-buffering", "no")
      resHeaders.delete("content-length")
      return new Response(sseStream(upstream.body, req.signal, this.keepaliveMs), {
        status: upstream.status,
        headers: resHeaders,
      })
    }
    return new Response(upstream.body, { status: upstream.status, headers: resHeaders })
  }

  prepareWebSocket(
    req: Request,
    target: HttpTarget,
    opts: { readonly relayed: boolean },
  ): { readonly data: ProxyWsConn; readonly headers?: Record<string, string> } {
    return this.wsProxy.prepare(req, target, opts)
  }

  openProxySocket(ws: ServerWebSocket<ProxyWsConn>): void {
    this.wsProxy.open(ws)
  }

  messageProxySocket(ws: ServerWebSocket<ProxyWsConn>, message: string | Buffer): void {
    this.wsProxy.message(ws, message)
  }

  closeProxySocket(ws: ServerWebSocket<ProxyWsConn>, code = 1000, reason = ""): void {
    this.wsProxy.close(ws, code, reason)
  }

  private buildUpstreamHeaders(req: Request, target: HttpTarget, method: string, sealed: boolean): Headers {
    const out = new Headers()
    const port = portAt(target.place)
    req.headers.forEach((value, name) => {
      const lower = name.toLowerCase()
      if (
        HOP_BY_HOP_REQ.has(lower) ||
        lower.startsWith("sec-fetch-") ||
        lower.startsWith("x-forwarded-") ||
        lower.startsWith("cf-")
      ) {
        return
      }
      out.append(name, value)
    })
    out.set("host", `localhost:${port}`)
    out.set("accept-encoding", "identity")
    out.set("sec-fetch-site", "same-origin")
    if (req.headers.has("origin") || (method !== "GET" && method !== "HEAD" && method !== "OPTIONS")) {
      out.set("origin", `http://localhost:${port}`)
    }
    const referer = req.headers.get("referer")
    if (referer) {
      const rewritten = rewriteReferer(referer, prefixOf(target), port)
      if (rewritten) out.set("referer", rewritten)
    }
    const pathname = new URL(target.targetPath, "http://localhost").pathname
    const cookie = this.cookies.headerFor(
      target.credential,
      target.place,
      pathname,
      sealed || siteOf(target) ? null : req.headers.get("cookie"),
      this.now(),
    )
    if (cookie) out.set("cookie", cookie)
    return out
  }

  private async fetchUpstream(
    req: Request,
    { place, targetPath }: HttpTarget,
    asked: RequestInit,
  ): Promise<Response | { readonly failed: Response }> {
    const init: RequestInit = { ...asked, redirect: "manual", signal: req.signal }
    const { far } = this.opts
    const ask = () =>
      far && isFar(place) ? far.fetch(place, targetPath, init) : this.fetchLoopback(portAt(place), targetPath, init)
    const plain = (body: string, status: number, type: string) => ({
      failed: new Response(body, { status, headers: { "Content-Type": type, "Cache-Control": "no-store" } }),
    })
    const giveUp = AbortSignal.any([req.signal, AbortSignal.timeout(HOLD_EVENTS_MS)])
    for (;;) {
      try {
        return await ask()
      } catch (err) {
        if (req.signal.aborted) return { failed: new Response(null, { status: 499 }) }
        const accept = req.headers.get("accept") ?? ""
        if (far && err instanceof PortDown) {
          if (accept.includes("text/event-stream")) {
            if (giveUp.aborted) return plain("retry: 1000\n\n", 200, "text/event-stream")
            await far.untilOpen(place, giveUp)
            continue
          }
          if (asked.method === "GET" && accept.includes("text/html")) far.missedPage(place)
          return plain(`${err.message}\n`, 502, "text/plain; charset=utf-8")
        }
        const why = errorMessage(err)
        return plain(`Could not reach localhost:${portAt(place)}: ${why}\n`, 502, "text/plain; charset=utf-8")
      }
    }
  }

  private async fetchLoopback(port: number, targetPath: string, init: RequestInit): Promise<Response> {
    try {
      return await fetch(`http://127.0.0.1:${port}${targetPath}`, init)
    } catch (err) {
      if (!isConnectionRefused(err)) throw err
      return fetch(`http://[::1]:${port}${targetPath}`, init)
    }
  }

  private pruneExpired(): void {
    const t = this.now()
    for (const [id, rec] of [...this.grants.entries()]) {
      if (rec.expiresAt > t) continue
      this.grants.delete(id)
      this.byOwnerPort.delete(`${rec.credential}\0${rec.place}`)
    }
  }
}
