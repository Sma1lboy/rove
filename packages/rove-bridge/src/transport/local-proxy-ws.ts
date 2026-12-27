import type { ServerWebSocket } from "bun"
import type { LocalCookieJar } from "./local-proxy-cookies.ts"
import { PROXY_MAX_RELAY_FRAME_BYTES } from "./local-proxy-shim.ts"
import { PROXY_WAITING_MAX, sendOrEnd } from "./outgoing.ts"
import type { FarPorts } from "./preview/far-ports.ts"
import { isFar, portAt } from "./preview/place.ts"

const WS_PROTO_PARAM = "_rove_wsp"
const LOOPBACK = ["127.0.0.1", "[::1]"]

export interface ProxyWsConn {
  readonly kind: "proxy"
  readonly credential: string
  readonly place: number
  readonly targetPath: string
  readonly protocols: readonly string[]
  readonly relayed: boolean
  upstream: WebSocket | null
  readonly pending: Array<string | Uint8Array>
  closed: boolean
}

function safeCloseCode(code: number | undefined): number {
  if (typeof code !== "number" || !Number.isInteger(code)) return 1000
  if (code === 1000) return 1000
  if (code >= 3000 && code <= 4999) return code
  return 1000
}

function extractWsProtocols(req: Request, targetPath: string): { targetPath: string; protocols: string[] } {
  const protocols: string[] = []
  const header = req.headers.get("sec-websocket-protocol")
  if (header) {
    for (const part of header.split(",")) {
      const trimmed = part.trim()
      if (trimmed) protocols.push(trimmed)
    }
  }
  const url = new URL(targetPath, "http://localhost")
  const fromQuery = url.searchParams.getAll(WS_PROTO_PARAM)
  if (fromQuery.length > 0) {
    for (const raw of fromQuery) {
      for (const part of raw.split(",")) {
        const trimmed = part.trim()
        if (trimmed && !protocols.includes(trimmed)) protocols.push(trimmed)
      }
    }
    url.searchParams.delete(WS_PROTO_PARAM)
  }
  return { targetPath: `${url.pathname}${url.search}`, protocols }
}

function pass(ws: ServerWebSocket<ProxyWsConn>, data: string | Uint8Array): void {
  if (ws.getBufferedAmount() > PROXY_WAITING_MAX) ws.terminate()
  else sendOrEnd(ws, data)
}

export class LocalProxySockets {
  private readonly sockets = new Set<ServerWebSocket<ProxyWsConn>>()

  constructor(
    private readonly cookies: LocalCookieJar,
    private readonly now: () => number,
    private readonly log?: (line: string) => void,
    private readonly far?: Pick<FarPorts, "socketUrls" | "look">,
  ) {}

  prepare(
    req: Request,
    target: { readonly credential: string; readonly place: number; readonly targetPath: string },
    opts: { readonly relayed: boolean },
  ): { readonly data: ProxyWsConn; readonly headers?: Record<string, string> } {
    const { targetPath, protocols } = extractWsProtocols(req, target.targetPath)
    const data: ProxyWsConn = {
      kind: "proxy",
      credential: target.credential,
      place: target.place,
      targetPath,
      protocols,
      relayed: opts.relayed,
      upstream: null,
      pending: [],
      closed: false,
    }
    const selected = protocols[0]
    return {
      data,
      ...(selected && req.headers.has("sec-websocket-protocol")
        ? { headers: { "Sec-WebSocket-Protocol": selected } }
        : {}),
    }
  }

  open(ws: ServerWebSocket<ProxyWsConn>): void {
    this.sockets.add(ws)
    const { place, targetPath } = ws.data
    if (!this.far || !isFar(place)) {
      this.dialUpstream(
        ws,
        LOOPBACK.map((host) => `ws://${host}:${place}${targetPath}`),
      )
      return
    }
    this.far.socketUrls(place, targetPath).then(
      (urls) => this.dialUpstream(ws, urls),
      () => this.close(ws, 1011, "that computer is not connected"),
    )
  }

  message(ws: ServerWebSocket<ProxyWsConn>, message: string | Buffer): void {
    const conn = ws.data
    if (conn.closed) return
    const payload = typeof message === "string" ? message : new Uint8Array(message)
    if (conn.upstream && conn.upstream.readyState === WebSocket.OPEN) {
      try {
        conn.upstream.send(payload)
      } catch {
        this.close(ws, 1011, "upstream send failed")
      }
      return
    }
    if (conn.pending.length < 64) conn.pending.push(payload)
  }

  close(ws: ServerWebSocket<ProxyWsConn>, code = 1000, reason = ""): void {
    const conn = ws.data
    this.sockets.delete(ws)
    if (conn.closed) return
    conn.closed = true
    conn.pending.length = 0
    const upstream = conn.upstream
    conn.upstream = null
    if (upstream && (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING)) {
      try {
        upstream.close(safeCloseCode(code), reason)
      } catch {}
    }
    try {
      ws.close(safeCloseCode(code), reason)
    } catch {}
  }

  revokeCredential(credential: string): void {
    for (const ws of [...this.sockets]) {
      if (ws.data.credential === credential) this.close(ws, 4401, "revoked")
    }
  }

  closePreview(credential: string, place: number): void {
    for (const ws of [...this.sockets]) {
      if (ws.data.credential === credential && ws.data.place === place) this.close(ws, 4401, "closed")
    }
  }

  private dialUpstream(ws: ServerWebSocket<ProxyWsConn>, [url = "", ...others]: readonly string[]): void {
    const conn = ws.data
    const port = portAt(conn.place)
    if (conn.closed) return
    const pathname = new URL(conn.targetPath, "http://localhost").pathname
    const cookie = this.cookies.headerFor(conn.credential, conn.place, pathname, null, this.now())
    const headers: Record<string, string> = {
      host: `localhost:${port}`,
      origin: `http://localhost:${port}`,
      ...(cookie ? { cookie } : {}),
    }
    let upstream: WebSocket
    try {
      const BunWs = WebSocket as unknown as new (
        url: string,
        opts: { protocols?: string[]; headers?: Record<string, string> },
      ) => WebSocket
      upstream = new BunWs(url, {
        ...(conn.protocols.length > 0 ? { protocols: [...conn.protocols] } : {}),
        headers,
      })
    } catch {
      this.close(ws, 1011, "upstream websocket failed")
      return
    }
    upstream.binaryType = "arraybuffer"
    conn.upstream = upstream
    let opened = false
    upstream.addEventListener("open", () => {
      opened = true
      if (conn.closed) {
        try {
          upstream.close(1000)
        } catch {}
        return
      }
      for (const queued of conn.pending.splice(0)) {
        try {
          upstream.send(queued as string | BufferSource)
        } catch {
          this.close(ws, 1011, "upstream flush failed")
          return
        }
      }
    })
    upstream.addEventListener("message", (ev) => {
      if (conn.closed) return
      const data = ev.data
      if (typeof data === "string") {
        if (conn.relayed && Buffer.byteLength(data, "utf8") > PROXY_MAX_RELAY_FRAME_BYTES) {
          this.log?.(`[rove-bridge] local-proxy dropped >512KB ws text frame on :${port}`)
          return
        }
        pass(ws, data)
        return
      }
      const bytes =
        data instanceof ArrayBuffer
          ? new Uint8Array(data)
          : ArrayBuffer.isView(data)
            ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
            : null
      if (!bytes) return
      if (conn.relayed && bytes.byteLength > PROXY_MAX_RELAY_FRAME_BYTES) {
        this.log?.(`[rove-bridge] local-proxy dropped >512KB ws binary frame on :${port}`)
        return
      }
      pass(ws, bytes)
    })
    upstream.addEventListener("close", (ev) => {
      if (!opened && others.length > 0) {
        this.dialUpstream(ws, others)
        return
      }
      if (isFar(conn.place) && !conn.closed) void this.far?.look(conn.place)
      this.close(ws, ev.code, ev.reason)
    })
    upstream.addEventListener("error", () => {
      if (!opened && others.length > 0) return
      if (!opened) this.close(ws, 1011, `localhost:${port} websocket unreachable`)
    })
  }
}
