import { randomBytes } from "node:crypto"
import { HERE_PATH, OPEN_PATH } from "@sma1lboy/rove-core/lib/pure/preview/preview-pass.ts"
import type { Server, ServerWebSocket } from "bun"
import type { LocalCookieJar } from "../local-proxy-cookies.ts"
import type { LocalProxySockets, ProxyWsConn } from "../local-proxy-ws.ts"
import { BridgeError } from "../protocol.ts"
import { readCapped } from "../read-capped.ts"
import { placeLabel, placeOfLabel, portAt } from "./place.ts"
import {
  COOKIE_PATH,
  type PreviewSite,
  TO_PATH,
  comesFromItself,
  holdsPass,
  mayAsk,
  opensPage,
  passCookie,
  revisionCookie,
} from "./preview-gate.ts"
import { entryPage } from "./preview-page.ts"
import { type PortRange, PreviewPorts } from "./preview-ports.ts"

const TICKET_MS = 30_000
const AFTER_LAST_VIEWER_MS = 60_000
const IDLE_SECONDS = 255
export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024
const MAX_TICKET_BYTES = 100
const MAX_COOKIE_BYTES = 32 * 1024

export interface PreviewTarget {
  readonly place: number
  readonly credential: string
  readonly targetPath: string
  readonly site: PreviewSite
}

export interface PreviewOptions {
  readonly host?: string | null
  readonly portsPath?: string
  readonly portRange?: PortRange
  readonly afterLastViewerMs?: number
}

interface PreviewDeps extends PreviewOptions {
  readonly cookies: LocalCookieJar
  readonly sockets: LocalProxySockets
  readonly blocked: (place: number) => boolean
  readonly credentialValid: (credential: string) => boolean
  readonly refusesSocket: (place: number) => Response | null
  readonly http: (req: Request, target: PreviewTarget) => Promise<Response>
  readonly now: () => number
}

interface Preview {
  readonly credential: string
  readonly place: number
  readonly secret: string
  readonly roveBySite: Map<string, string>
  readonly viewers: Set<AbortSignal>
  closing?: ReturnType<typeof setTimeout>
}

interface Ticket {
  readonly preview: Preview
  readonly own: string
  readonly expiresAt: number
}

type AnyServer = Server<ProxyWsConn>

interface Upgrader {
  timeout(req: Request, seconds: number): void
  upgrade(req: Request, options: { data: ProxyWsConn; headers?: Record<string, string> }): boolean
}

const inUse = (err: unknown): boolean =>
  typeof err === "object" && err !== null && "code" in err && err.code === "EADDRINUSE"

const text = (body: string, status: number): Response =>
  new Response(`${body}\n`, { status, headers: { "Cache-Control": "no-store" } })

export class Previews {
  private readonly open = new Map<string, Preview>()
  private readonly tickets = new Map<string, Ticket>()
  private readonly listeners = new Map<number, { readonly listen: number; readonly servers: readonly AnyServer[] }>()
  private readonly asked = new Map<number, number>()
  private readonly addresses = new Set<string>()
  private readonly ports: PreviewPorts

  constructor(private readonly deps: PreviewDeps) {
    this.ports = new PreviewPorts(deps.portsPath, deps.portRange)
  }

  serveOn(address: string): void {
    this.addresses.add(address)
  }

  owns(port: number): boolean {
    return [...this.listeners.values()].some((l) => l.listen === port)
  }

  offers(rove: string): boolean {
    return rove.startsWith("http:") ? this.addresses.size > 0 : Boolean(this.deps.host)
  }

  grant(credential: string, place: number, rove: string, viewer: AbortSignal) {
    const own = this.siteFor(rove, place)
    const key = `${credential}\0${place}`
    let preview = this.open.get(key)
    if (!preview) {
      preview = {
        credential,
        place,
        secret: randomBytes(32).toString("base64url"),
        roveBySite: new Map(),
        viewers: new Set(),
      }
      this.open.set(key, preview)
    }
    preview.roveBySite.set(own, rove)
    this.watch(preview, viewer)
    const now = this.deps.now()
    for (const [id, old] of this.tickets) if (old.expiresAt <= now) this.tickets.delete(id)
    const ticket = randomBytes(24).toString("base64url")
    this.tickets.set(ticket, { preview, own, expiresAt: now + TICKET_MS })
    return { port: portAt(place), origin: own, ticket, asked: this.asked.get(place) ?? 0 }
  }

  revokeCredential(credential: string): void {
    for (const preview of [...this.open.values()]) if (preview.credential === credential) this.close(preview)
  }

  placeOfHost(host: string | null): number | null {
    if (!this.deps.host || host === null) return null
    const [before, after] = this.deps.host.split("*") as [string, string]
    const name = host.toLowerCase().replace(/:\d+$/, "")
    if (!name.startsWith(before) || !name.endsWith(after)) return null
    const label = name.slice(before.length, name.length - after.length)
    return placeOfLabel(label)
  }

  isStray(host: string | null, publicHost: string | null): boolean {
    const beside = this.deps.host?.split("*")[1]
    const name = (host ?? "").toLowerCase().replace(/:\d+$/, "")
    return Boolean(beside && name.endsWith(beside)) && name !== publicHost?.toLowerCase()
  }

  async answer(req: Request, server: Upgrader, place: number, own: string): Promise<Response | undefined> {
    this.asked.set(place, (this.asked.get(place) ?? 0) + 1)
    server.timeout(req, IDLE_SECONDS)
    const { pathname, search, searchParams } = new URL(req.url)
    if (pathname === OPEN_PATH) return this.redeem(req, place, own)
    const preview = this.passed(req, place, own)
    const rove = preview?.roveBySite.get(own)
    const site = { own, rove: rove ?? "" }
    if (!preview || !rove || pathname === TO_PATH || !mayAsk(req, site)) {
      if (opensPage(req)) return entryPage(req, this.rovesOf(place, own))
      return preview ? text("forbidden", 403) : text("unauthorized", 401)
    }
    if (this.deps.blocked(place)) return text("port blocked", 403)
    if (pathname === HERE_PATH) return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } })
    if (pathname === COOKIE_PATH) return this.pageCookies(req, preview, own, searchParams.get("path") ?? "/")
    const target = { place, credential: preview.credential, targetPath: `${pathname}${search}`, site }
    if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") return this.deps.http(req, target)
    const refused = this.deps.refusesSocket(place)
    if (refused) return refused
    const up = this.deps.sockets.prepare(req, target, { relayed: false })
    return server.upgrade(req, { data: up.data, headers: up.headers })
      ? undefined
      : text("websocket upgrade failed", 400)
  }

  private siteFor(rove: string, place: number): string {
    const page = new URL(rove)
    if (page.protocol === "https:") {
      return `https://${(this.deps.host ?? "").replace("*", placeLabel(place))}${page.port && `:${page.port}`}`
    }
    if (page.hostname.startsWith("[")) {
      throw new BridgeError("PREVIEW_ADDRESS", "a page opened at an IPv6 address cannot show another port")
    }
    return `http://${page.hostname}:${this.listenFor(place)}`
  }

  private listenFor(place: number): number {
    const running = this.listeners.get(place)
    if (running) return running.listen
    for (const listen of this.ports.candidates(place)) {
      if (this.deps.blocked(listen)) continue
      const servers: AnyServer[] = []
      try {
        for (const hostname of this.addresses) servers.push(this.serve(hostname, listen, place))
      } catch (err) {
        for (const server of servers) void server.stop(true)
        if (inUse(err)) continue
        throw err
      }
      this.ports.keep(listen, place)
      this.listeners.set(place, { listen, servers })
      return listen
    }
    throw new BridgeError("PREVIEW_PORTS_FULL", "no free port for a preview")
  }

  private serve(hostname: string, listen: number, place: number): AnyServer {
    const { sockets } = this.deps
    return Bun.serve<ProxyWsConn, never>({
      hostname,
      port: listen,
      idleTimeout: IDLE_SECONDS,
      maxRequestBodySize: MAX_UPLOAD_BYTES,
      fetch: (req, server) =>
        this.answer(req, server, place, `http://${(req.headers.get("host") ?? "").toLowerCase()}`),
      websocket: {
        maxPayloadLength: 8 * 1024 * 1024,
        open: (ws: ServerWebSocket<ProxyWsConn>) => sockets.open(ws),
        message: (ws, message) => sockets.message(ws, message),
        close: (ws, code, reason) => sockets.close(ws, code, reason),
      },
    })
  }

  private async redeem(req: Request, place: number, own: string): Promise<Response> {
    if (req.method !== "POST" || !comesFromItself(req, own)) return text("forbidden", 403)
    const id = String(await readCapped(req, MAX_TICKET_BYTES))
    const ticket = this.tickets.get(id)
    this.tickets.delete(id)
    const live = ticket && this.open.get(`${ticket.preview.credential}\0${place}`) === ticket.preview
    if (!ticket || !live || ticket.own !== own || ticket.expiresAt <= this.deps.now())
      return text("ticket expired", 403)
    return new Response(null, {
      status: 204,
      headers: { "Cache-Control": "no-store", "Set-Cookie": passCookie(own, ticket.preview.secret) },
    })
  }

  private async pageCookies(req: Request, preview: Preview, own: string, path: string): Promise<Response> {
    if (!comesFromItself(req, own)) return text("forbidden", 403)
    const { cookies } = this.deps
    const headers = new Headers({ "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" })
    if (req.method === "POST") {
      const written = await readCapped(req, MAX_COOKIE_BYTES)
      if (!written) return text("too large", 413)
      cookies.storeFromPage(preview.credential, preview.place, String(written), path)
      headers.set("Set-Cookie", revisionCookie(own, cookies.revision()))
    }
    return new Response(cookies.pageCookies(preview.credential, preview.place, path), { headers })
  }

  private passed(req: Request, place: number, own: string): Preview | null {
    for (const preview of this.open.values()) {
      if (preview.place !== place || !holdsPass(req, own, preview.secret)) continue
      if (this.deps.credentialValid(preview.credential)) return preview
      this.close(preview)
      return null
    }
    return null
  }

  private rovesOf(place: number, own: string): string[] {
    const roves = [...this.open.values()].filter((p) => p.place === place).map((p) => p.roveBySite.get(own))
    return [...new Set(roves.filter((r) => r !== undefined))]
  }

  private watch(preview: Preview, viewer: AbortSignal): void {
    if (viewer.aborted) {
      this.leaveIfEmpty(preview)
      return
    }
    clearTimeout(preview.closing)
    if (preview.viewers.has(viewer)) return
    preview.viewers.add(viewer)
    viewer.addEventListener(
      "abort",
      () => {
        preview.viewers.delete(viewer)
        this.leaveIfEmpty(preview)
      },
      { once: true },
    )
  }

  private leaveIfEmpty(preview: Preview): void {
    if (preview.viewers.size > 0) return
    clearTimeout(preview.closing)
    preview.closing = setTimeout(() => this.close(preview), this.deps.afterLastViewerMs ?? AFTER_LAST_VIEWER_MS)
    preview.closing.unref?.()
  }

  private close(preview: Preview): void {
    clearTimeout(preview.closing)
    const key = `${preview.credential}\0${preview.place}`
    if (this.open.get(key) !== preview) return
    this.open.delete(key)
    this.deps.sockets.closePreview(preview.credential, preview.place)
    if ([...this.open.values()].some((p) => p.place === preview.place)) return
    for (const server of this.listeners.get(preview.place)?.servers ?? []) void server.stop(true)
    this.listeners.delete(preview.place)
  }
}
