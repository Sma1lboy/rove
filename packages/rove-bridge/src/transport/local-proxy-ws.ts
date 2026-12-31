import type { ServerWebSocket } from "bun"
import type { LocalCookieJar } from "./local-proxy-cookies.ts"
import { PROXY_MAX_RELAY_FRAME_BYTES } from "./local-proxy-shim.ts"
import { PROXY_WAITING_MAX, sendOrEnd } from "./outgoing.ts"
import { hostAt, originAt, tlsOf } from "./preview/place.ts"
import type { Reach } from "./preview/reach.ts"

const ASKED_IN_QUERY = /[?&]_rove_ws([pm])=([^&]*)/g
const DIAL_SECONDS = 60
const NO_CODE = 1005
const LOST = 1006

type Upstream = WebSocket & { terminate(): void }
const BunSocket = WebSocket as unknown as new (
  url: string,
  options: { protocols?: string[]; headers: Record<string, string>; tls?: object },
) => Upstream

interface End {
  readonly code: number
  readonly reason: string
}

export interface ProxyWsConn {
  readonly kind: "proxy"
  readonly credential: string
  readonly place: number
  readonly relayed: boolean
  readonly mark: string
  readonly early: Array<string | Uint8Array>
  upstream: Upstream | null
  page: ServerWebSocket<ProxyWsConn> | null
  end: End | null
}

interface SocketTarget {
  readonly credential: string
  readonly place: number
  readonly targetPath: string
}

export interface Upgrader {
  timeout(req: Request, seconds: number): void
  upgrade(req: Request, options: { data: ProxyWsConn; headers?: Record<string, string> }): boolean
}

function askedOf(req: Request, targetPath: string) {
  const query = { p: "", m: "" }
  const path = targetPath.replace(ASKED_IN_QUERY, (_, name: "p" | "m", value: string) => {
    query[name] = decodeURIComponent(value)
    return ""
  })
  const offered = `${req.headers.get("sec-websocket-protocol") ?? ""},${query.p}`.split(",").map((p) => p.trim())
  return { path, mark: query.m, protocols: [...new Set(offered.filter(Boolean))] }
}

function hangUp(socket: Upstream | ServerWebSocket<ProxyWsConn>, { code, reason }: End): void {
  try {
    if (code === LOST) socket.terminate()
    else socket.close(code, reason)
  } catch {
    socket.close()
  }
}

export class LocalProxySockets {
  private readonly conns = new Set<ProxyWsConn>()

  constructor(
    private readonly cookies: LocalCookieJar,
    private readonly now: () => number,
    private readonly reach: Pick<Reach, "socketUrls" | "lost">,
    private readonly log?: (line: string) => void,
  ) {}

  async accept(
    req: Request,
    server: Upgrader,
    { credential, place, targetPath }: SocketTarget,
    { relayed }: { readonly relayed: boolean },
  ): Promise<Response | undefined> {
    const { path, mark, protocols } = askedOf(req, targetPath)
    const data: ProxyWsConn = {
      kind: "proxy",
      credential,
      place,
      relayed,
      mark: relayed ? mark : "",
      early: [],
      upstream: null,
      page: null,
      end: null,
    }
    server.timeout(req, DIAL_SECONDS)
    this.conns.add(data)
    const answered = await this.dial(data, path, protocols, req.signal)
    if (!answered) {
      this.end(data, LOST, "")
      if (!relayed) return new Response(`Could not reach ${hostAt(place)}\n`, { status: 502 })
    }
    const chosen = req.headers.has("sec-websocket-protocol") && data.upstream?.protocol
    if (server.upgrade(req, { data, ...(chosen ? { headers: { "Sec-WebSocket-Protocol": chosen } } : {}) }))
      return undefined
    this.end(data, LOST, "")
    return new Response("websocket upgrade failed\n", { status: 400 })
  }

  open(ws: ServerWebSocket<ProxyWsConn>): void {
    const conn = ws.data
    conn.page = ws
    if (conn.upstream) this.tell(conn, { protocol: conn.upstream.protocol })
    for (const data of conn.early.splice(0)) this.pass(ws, data)
    if (conn.end) this.endPage(ws, conn.end)
  }

  message({ data: conn }: ServerWebSocket<ProxyWsConn>, message: string | Buffer): void {
    if (conn.end) return
    try {
      conn.upstream?.send(typeof message === "string" ? message : new Uint8Array(message))
    } catch {
      this.end(conn, 1011, "upstream send failed")
    }
  }

  close({ data: conn }: ServerWebSocket<ProxyWsConn>, code: number, reason: string): void {
    conn.page = null
    this.end(conn, code, reason)
  }

  revokeCredential(credential: string): void {
    for (const conn of [...this.conns]) if (conn.credential === credential) this.end(conn, 4401, "revoked")
  }

  closePreview(credential: string, place: number): void {
    for (const conn of [...this.conns])
      if (conn.credential === credential && conn.place === place) this.end(conn, 4401, "closed")
  }

  private end(conn: ProxyWsConn, code: number, reason: string): void {
    if (conn.end) return
    conn.end = { code, reason }
    this.conns.delete(conn)
    if (conn.upstream) hangUp(conn.upstream, code === NO_CODE ? { code: 1000, reason } : conn.end)
    if (conn.page) this.endPage(conn.page, conn.end)
  }

  private endPage(ws: ServerWebSocket<ProxyWsConn>, end: End): void {
    if (ws.data.mark) this.tell(ws.data, end)
    else hangUp(ws, end)
  }

  private tell({ page, mark }: ProxyWsConn, said: End | { readonly protocol: string }): void {
    if (page && mark) sendOrEnd(page, `${mark}${JSON.stringify(said)}`)
  }

  private pass(ws: ServerWebSocket<ProxyWsConn>, data: string | Uint8Array): void {
    if (ws.getBufferedAmount() > PROXY_WAITING_MAX) ws.terminate()
    else sendOrEnd(ws, data)
  }

  private async dial(
    conn: ProxyWsConn,
    path: string,
    protocols: readonly string[],
    signal: AbortSignal,
  ): Promise<boolean> {
    const urls = await this.reach.socketUrls(conn.place, path).catch(() => [])
    for (const url of urls) {
      if (conn.end || signal.aborted) return false
      if (await this.dialOne(conn, url, path, protocols, signal)) return true
    }
    this.reach.lost(conn.place)
    return false
  }

  private dialOne(
    conn: ProxyWsConn,
    url: string,
    path: string,
    protocols: readonly string[],
    signal: AbortSignal,
  ): Promise<boolean> {
    const { credential, place } = conn
    const { pathname } = new URL(path, "http://localhost")
    const cookie = this.cookies.headerFor(credential, place, pathname, null, this.now())
    const { promise, resolve } = Promise.withResolvers<boolean>()
    let upstream: Upstream
    try {
      upstream = new BunSocket(url, {
        ...(protocols.length > 0 ? { protocols: [...protocols] } : {}),
        ...tlsOf(place),
        headers: { host: hostAt(place), origin: originAt(place), ...(cookie ? { cookie } : {}) },
      })
    } catch {
      return Promise.resolve(false)
    }
    upstream.binaryType = "arraybuffer"
    const giveUp = () => upstream.terminate()
    signal.addEventListener("abort", giveUp, { once: true })
    upstream.addEventListener("open", () => {
      if (conn.end) return giveUp()
      conn.upstream = upstream
      resolve(true)
    })
    upstream.addEventListener("message", ({ data }) => this.toPage(conn, data))
    upstream.addEventListener("error", () => resolve(false))
    upstream.addEventListener("close", ({ code, reason }) => {
      resolve(false)
      if (conn.upstream !== upstream || conn.end) return
      this.reach.lost(place)
      this.end(conn, code, reason)
    })
    return promise.finally(() => signal.removeEventListener("abort", giveUp))
  }

  private toPage(conn: ProxyWsConn, data: string | ArrayBuffer): void {
    if (conn.end) return
    const size = typeof data === "string" ? Buffer.byteLength(data) : data.byteLength
    if (conn.relayed && size > PROXY_MAX_RELAY_FRAME_BYTES) {
      this.log?.(`[rove-bridge] local-proxy dropped >512KB ws frame from ${hostAt(conn.place)}`)
      return
    }
    const said = typeof data === "string" ? data : new Uint8Array(data)
    if (conn.page) this.pass(conn.page, said)
    else conn.early.push(said)
  }
}
