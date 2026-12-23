import type { RelayTunnelClient, TunnelWebSocket } from "@hsinsekai-nanami/client"
import type { RelayProxySocket, RelayStreamInit, RelayTransport } from "./relay-transport.ts"

export type Tunnel = Pick<RelayTunnelClient, "state" | "connect" | "fetch" | "openSocket" | "close" | "lastFrameAt">

const SILENT_MS = 5000
const TOKEN_PROTOCOL = "rove.bearer."
const NO_BODY = new Set([101, 204, 205, 304])
export const MAX_RELAY_PROXY_BODY_BYTES = 512 * 1024

function up(tunnel: Tunnel): Promise<void> {
  return tunnel.state === "ready" ? Promise.resolve() : tunnel.connect()
}

function createRelaySocketClass(tunnel: Tunnel): RelayTransport["WebSocket"] {
  class RelaySocket {
    static readonly OPEN = 1
    readyState = 0
    onopen: ((ev: Event) => void) | null = null
    onmessage: ((ev: { data: string }) => void) | null = null
    onclose: ((ev: Event) => void) | null = null
    onerror: ((ev: Event) => void) | null = null
    private sock: TunnelWebSocket | null = null

    constructor(url: string, protocols: string[]) {
      const token = protocols.find((p) => p.startsWith(TOKEN_PROTOCOL))?.slice(TOKEN_PROTOCOL.length)
      const path = new URL(url, "http://relay").pathname + (token ? `?token=${encodeURIComponent(token)}` : "")
      void this.open(path)
    }

    private async open(path: string): Promise<void> {
      try {
        await up(tunnel)
        const sock = await tunnel.openSocket(path)
        if (this.readyState === 3) {
          sock.close()
          return
        }
        this.sock = sock
        sock.onmessage = (data) =>
          this.onmessage?.({ data: typeof data === "string" ? data : new TextDecoder().decode(data) })
        sock.onclose = () => this.closed()
        this.readyState = 1
        this.onopen?.(new Event("open"))
      } catch {
        this.closed()
      }
    }

    send(data: string): void {
      this.sock?.send(data)
    }

    close(): void {
      const silent =
        this.readyState !== 3 && tunnel.state === "ready" && Date.now() - tunnel.lastFrameAt >= SILENT_MS
      this.sock?.close()
      if (silent) tunnel.close()
      this.closed()
    }

    private closed(): void {
      if (this.readyState === 3) return
      this.readyState = 3
      this.onclose?.(new Event("close"))
    }
  }
  return RelaySocket as unknown as RelayTransport["WebSocket"]
}

async function relayFetch(tunnel: Tunnel, path: string, init: RequestInit = {}): Promise<Response> {
  await up(tunnel)
  const body =
    typeof init.body === "string"
      ? init.body
      : init.body instanceof Uint8Array
        ? init.body
        : init.body instanceof ArrayBuffer
          ? new Uint8Array(init.body)
          : undefined
  const res = await tunnel.fetch(path, {
    method: init.method,
    headers: Object.fromEntries(new Headers(init.headers).entries()),
    body,
  })
  return new Response(NO_BODY.has(res.status) ? null : (res.bytes() as BodyInit), {
    status: res.status,
    headers: res.headers,
  })
}

async function relayFetchStream(tunnel: Tunnel, path: string, init: RelayStreamInit): Promise<void> {
  const bodyBytes =
    typeof init.body === "string"
      ? new TextEncoder().encode(init.body).byteLength
      : init.body instanceof Uint8Array
        ? init.body.byteLength
        : 0
  if (bodyBytes > MAX_RELAY_PROXY_BODY_BYTES) {
    init.onHeaders?.(413, { "content-type": "text/plain; charset=utf-8" })
    init.onChunk?.(new TextEncoder().encode("request body exceeds relay proxy limit"))
    return
  }
  await up(tunnel)
  await tunnel.fetch(path, {
    method: init.method,
    headers: init.headers,
    body: init.body,
    signal: init.signal,
    onHeaders: init.onHeaders,
    onChunk: init.onChunk,
  })
}

export function relayTransport(tunnel: Tunnel): RelayTransport {
  return {
    fetch: (path, init) => relayFetch(tunnel, path, init),
    fetchStream: (path, init) => relayFetchStream(tunnel, path, init),
    async openProxySocket(path: string): Promise<RelayProxySocket> {
      await up(tunnel)
      return tunnel.openSocket(path)
    },
    WebSocket: createRelaySocketClass(tunnel),
  }
}
