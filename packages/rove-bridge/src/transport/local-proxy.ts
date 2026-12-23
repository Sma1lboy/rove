import { randomBytes } from "node:crypto"
import type { ServerWebSocket } from "bun"
import { browserOriginAllowed } from "../auth/auth.ts"
import { LocalCookieJar, stripClientSetCookie } from "./local-proxy-cookies.ts"
import { PROXY_MAX_RELAY_FRAME_BYTES, buildLocalProxyShim, injectHtmlShim } from "./local-proxy-shim.ts"
import { LocalProxySockets, type ProxyWsConn } from "./local-proxy-ws.ts"
import { MediaLinks } from "./media.ts"
import { BridgeError } from "./protocol.ts"

export type { ProxyWsConn } from "./local-proxy-ws.ts"

const PROXY_PATH_PREFIX = "/__port/"
const GRANT_PATTERN = /^[A-Za-z0-9_-]{16,64}$/
const DEFAULT_GRANT_TTL_MS = 30 * 60_000
const DEFAULT_SSE_KEEPALIVE_MS = 20_000
const MAX_GRANTS = 128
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

const encoder = new TextEncoder()
const KEEPALIVE_BYTES = encoder.encode(": keepalive\n\n")

interface ProxyGrant {
  readonly grant: string
  readonly port: number
  readonly basePath: string
}

interface ResolvedProxyTarget {
  readonly grant: string
  readonly port: number
  readonly credential: string
  readonly targetPath: string
}

interface GrantRecord {
  readonly grant: string
  readonly port: number
  readonly credential: string
  expiresAt: number
}

interface LocalPortProxyOptions {
  readonly blockedPorts?: () => ReadonlySet<number>
  readonly credentialValid?: (credential: string) => boolean
  readonly cookieJarPath?: string
  readonly ttlMs?: number
  readonly keepaliveMs?: number
  readonly now?: () => number
  readonly log?: (line: string) => void
}

function isLoopbackRedirectHost(hostname: string, port: number): boolean {
  const lower = hostname.toLowerCase()
  const loop = lower === "localhost" || lower === "127.0.0.1" || lower === "[::1]" || lower.endsWith(".localhost")
  return loop && port > 0
}

function rewriteLocation(location: string, grant: string, port: number): string {
  const prefix = `${PROXY_PATH_PREFIX}${grant}`
  if (location.startsWith(`${prefix}/`) || location === prefix) return location
  if (location.startsWith("/") && !location.startsWith("//")) return `${prefix}${location}`
  try {
    const parsed = new URL(location)
    const parsedPort = Number(parsed.port || (parsed.protocol === "https:" ? 443 : 80))
    if (parsed.protocol === "http:" && isLoopbackRedirectHost(parsed.hostname, parsedPort) && parsedPort === port) {
      return `${prefix}${parsed.pathname}${parsed.search}${parsed.hash}`
    }
  } catch {
    return location
  }
  return location
}

function rewriteReferer(referer: string, grant: string, port: number): string | null {
  try {
    const parsed = new URL(referer)
    const prefix = `${PROXY_PATH_PREFIX}${grant}`
    let path = parsed.pathname || "/"
    if (path === prefix) path = "/"
    else if (path.startsWith(`${prefix}/`)) path = path.slice(prefix.length) || "/"
    return `http://localhost:${port}${path}${parsed.search}`
  } catch {
    return null
  }
}

function isConnectionRefused(err: unknown): boolean {
  if (!err || typeof err !== "object") return false
  const code = "code" in err ? String(err.code) : ""
  const msg = "message" in err ? String(err.message) : ""
  return code === "ConnectionRefused" || code === "ECONNREFUSED" || /ECONNREFUSED|Unable to connect/i.test(msg)
}

function parseProxyPath(pathname: string): { grant: string; rest: string } | null {
  if (!pathname.startsWith(PROXY_PATH_PREFIX)) return null
  const after = pathname.slice(PROXY_PATH_PREFIX.length)
  const slash = after.indexOf("/")
  const grant = slash === -1 ? after : after.slice(0, slash)
  if (!GRANT_PATTERN.test(grant)) return null
  const rest = slash === -1 ? "/" : after.slice(slash) || "/"
  return { grant, rest }
}

export class LocalPortProxy {
  readonly cookies: LocalCookieJar
  readonly media: MediaLinks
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
    this.wsProxy = new LocalProxySockets(this.cookies, this.now, opts.log)
  }

  blockPort(port: number | undefined): void {
    if (typeof port === "number" && Number.isInteger(port) && port > 0) this.extraBlockedPorts.add(port)
  }

  private isBlockedPort(port: number): boolean {
    return this.extraBlockedPorts.has(port) || this.opts.blockedPorts?.().has(port) === true
  }

  grant(credential: string, port: number): ProxyGrant {
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new BridgeError("BAD_ARGS", "port must be an integer in 1..65535")
    }
    if (this.isBlockedPort(port)) {
      throw new BridgeError("PORT_BLOCKED", `port ${port} belongs to Rove and cannot be proxied`)
    }
    this.pruneExpired()
    const ownerKey = `${credential}\0${port}`
    const existingId = this.byOwnerPort.get(ownerKey)
    if (existingId) {
      const existing = this.grants.get(existingId)
      if (existing) {
        existing.expiresAt = this.now() + this.ttlMs
        return { grant: existing.grant, port, basePath: `${PROXY_PATH_PREFIX}${existing.grant}/` }
      }
      this.byOwnerPort.delete(ownerKey)
    }
    while (this.grants.size >= MAX_GRANTS) {
      const oldest = this.grants.keys().next().value
      if (oldest === undefined) break
      const rec = this.grants.get(oldest)
      this.grants.delete(oldest)
      if (rec) this.byOwnerPort.delete(`${rec.credential}\0${rec.port}`)
    }
    const grant = randomBytes(24).toString("base64url")
    this.grants.set(grant, { grant, port, credential, expiresAt: this.now() + this.ttlMs })
    this.byOwnerPort.set(ownerKey, grant)
    return { grant, port, basePath: `${PROXY_PATH_PREFIX}${grant}/` }
  }

  revokeCredential(credential: string): void {
    for (const [id, rec] of [...this.grants.entries()]) {
      if (rec.credential !== credential) continue
      this.grants.delete(id)
      this.byOwnerPort.delete(`${rec.credential}\0${rec.port}`)
    }
    this.media.revokeCredential(credential)
    this.cookies.clearCredential(credential)
    this.wsProxy.revokeCredential(credential)
  }

  resolveRequest(
    req: Request,
    opts: { readonly publicHost?: string | null; readonly allowRefererFallback?: boolean; readonly relayed?: boolean },
  ): ResolvedProxyTarget | Response | null {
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
    return verified instanceof Response ? null : verified
  }

  private verifyGrant(
    req: Request,
    grant: string,
    targetPath: string,
    publicHost: string | null,
    relayed: boolean,
  ): ResolvedProxyTarget | Response {
    const origin = req.headers.get("origin")
    if (!relayed && origin !== null && !browserOriginAllowed(origin, req.headers.get("host"), publicHost)) {
      return new Response("forbidden\n", { status: 403 })
    }
    this.pruneExpired()
    const rec = this.grants.get(grant)
    if (!rec) return new Response("proxy session expired\n", { status: 401 })
    if (this.opts.credentialValid && !this.opts.credentialValid(rec.credential)) {
      this.revokeCredential(rec.credential)
      return new Response("unauthorized\n", { status: 401 })
    }
    if (this.isBlockedPort(rec.port)) {
      return new Response("port blocked\n", { status: 403 })
    }
    rec.expiresAt = this.now() + this.ttlMs
    return { grant: rec.grant, port: rec.port, credential: rec.credential, targetPath }
  }

  async handleHttp(req: Request, target: ResolvedProxyTarget, opts: { readonly relayed: boolean }): Promise<Response> {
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
    const headers = this.buildUpstreamHeaders(req, target, method)
    let upstream: Response
    try {
      upstream = await this.fetchLoopback(target.port, target.targetPath, {
        method,
        headers,
        body: body as BodyInit | undefined,
        redirect: "manual",
        signal: req.signal,
      })
    } catch (err) {
      if (req.signal.aborted) return new Response(null, { status: 499 })
      const msg = err instanceof Error ? err.message : String(err)
      return new Response(`Could not reach localhost:${target.port}: ${msg}\n`, {
        status: 502,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
      })
    }
    const pathname = new URL(target.targetPath, "http://localhost").pathname
    const setCookies = upstream.headers.getSetCookie()
    this.cookies.store(target.credential, target.port, setCookies, pathname, this.now())

    const resHeaders = new Headers()
    upstream.headers.forEach((value, name) => {
      const lower = name.toLowerCase()
      if (STRIPPED_RES_HEADERS.has(lower)) return
      if (lower === "location") {
        resHeaders.set("location", rewriteLocation(value, target.grant, target.port))
        return
      }
      resHeaders.append(name, value)
    })
    for (const raw of setCookies) {
      const clientCookie = stripClientSetCookie(raw)
      if (clientCookie) resHeaders.append("set-cookie", clientCookie)
    }
    resHeaders.set("referrer-policy", "same-origin")

    const contentType = (upstream.headers.get("content-type") ?? "").toLowerCase()
    if (method === "HEAD" || upstream.status === 204 || upstream.status === 304) {
      void upstream.body?.cancel()
      return new Response(null, { status: upstream.status, headers: resHeaders })
    }
    if (contentType.includes("text/html")) {
      const html = await upstream.text()
      const shim = buildLocalProxyShim({ grant: target.grant, port: target.port, relayed: opts.relayed })
      const rewritten = injectHtmlShim(html, shim)
      resHeaders.delete("content-length")
      resHeaders.delete("content-encoding")
      return new Response(rewritten, { status: upstream.status, headers: resHeaders })
    }
    if (contentType.includes("text/event-stream") && upstream.body) {
      resHeaders.set("cache-control", "no-cache, no-transform")
      resHeaders.set("x-accel-buffering", "no")
      resHeaders.delete("content-length")
      return new Response(this.sseStream(upstream.body, req.signal), { status: upstream.status, headers: resHeaders })
    }
    return new Response(upstream.body, { status: upstream.status, headers: resHeaders })
  }

  prepareWebSocket(
    req: Request,
    target: ResolvedProxyTarget,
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

  private buildUpstreamHeaders(req: Request, target: ResolvedProxyTarget, method: string): Headers {
    const out = new Headers()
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
    out.set("host", `localhost:${target.port}`)
    out.set("accept-encoding", "identity")
    out.set("sec-fetch-site", "same-origin")
    if (req.headers.has("origin") || (method !== "GET" && method !== "HEAD" && method !== "OPTIONS")) {
      out.set("origin", `http://localhost:${target.port}`)
    }
    const referer = req.headers.get("referer")
    if (referer) {
      const rewritten = rewriteReferer(referer, target.grant, target.port)
      if (rewritten) out.set("referer", rewritten)
    }
    const pathname = new URL(target.targetPath, "http://localhost").pathname
    const cookie = this.cookies.headerFor(
      target.credential,
      target.port,
      pathname,
      req.headers.get("cookie"),
      this.now(),
    )
    if (cookie) out.set("cookie", cookie)
    return out
  }

  private async fetchLoopback(port: number, targetPath: string, init: RequestInit): Promise<Response> {
    try {
      return await fetch(`http://127.0.0.1:${port}${targetPath}`, init)
    } catch (err) {
      if (!isConnectionRefused(err)) throw err
      return fetch(`http://[::1]:${port}${targetPath}`, init)
    }
  }

  private sseStream(body: ReadableStream<Uint8Array>, signal: AbortSignal): ReadableStream<Uint8Array> {
    const reader = body.getReader()
    const keepaliveMs = this.keepaliveMs
    let timer: ReturnType<typeof setInterval> | null = null
    let done = false
    const stop = () => {
      if (done) return
      done = true
      if (timer) {
        clearInterval(timer)
        timer = null
      }
    }
    return new ReadableStream<Uint8Array>({
      start(controller) {
        const onAbort = () => {
          stop()
          void reader.cancel().catch(() => undefined)
          try {
            controller.close()
          } catch {}
        }
        signal.addEventListener("abort", onAbort, { once: true })
        timer = setInterval(() => {
          if (done) return
          try {
            controller.enqueue(KEEPALIVE_BYTES)
          } catch {
            stop()
          }
        }, keepaliveMs)
        void (async () => {
          try {
            while (!done) {
              const chunk = await reader.read()
              if (chunk.done) break
              if (!done) controller.enqueue(chunk.value)
            }
          } catch {
          } finally {
            signal.removeEventListener("abort", onAbort)
            stop()
            try {
              controller.close()
            } catch {}
          }
        })()
      },
      cancel() {
        stop()
        return reader.cancel()
      },
    })
  }

  private pruneExpired(): void {
    const t = this.now()
    for (const [id, rec] of [...this.grants.entries()]) {
      if (rec.expiresAt > t) continue
      this.grants.delete(id)
      this.byOwnerPort.delete(`${rec.credential}\0${rec.port}`)
    }
  }
}
