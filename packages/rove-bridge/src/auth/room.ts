import { createHash, randomBytes, timingSafeEqual } from "node:crypto"
import { RelayAgent } from "@hsinsekai-nanami/agent"
import type { ServerWebSocket } from "bun"
import { computerName } from "../computer-name.ts"
import { BridgeError, parseRequest, pushEvent, requestIdOf, responseError, responseOk } from "../transport/protocol.ts"
import { type WebRoot, serveWebFile } from "../transport/web-static.ts"
import { WEB_SUBPROTOCOL, presentedToken } from "./auth.ts"

const GONE = 4401
const GOODBYE_MS = 1000
const FRAME_MAX = 64 * 1024

export interface RoomKey {
  readonly code: string
  readonly sha256: string
}

export interface RoomHost {
  readonly server: () => string
  readonly web: WebRoot
  readonly tunnel?: (code: string, port: number) => { stop(): void }
}

export interface Visitor {
  readonly subs: Map<string, () => void>
  push(event: string, data: unknown): void
}

export interface RoomRules {
  readonly ops: ReadonlySet<string>
  answer(visitor: Visitor, op: string, args: Readonly<Record<string, unknown>>): Promise<unknown>
  refused?(code: string): void
}

const sha = (token: string): string => createHash("sha256").update(token).digest("hex")

function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

export function newRoomKey(tokenPrefix: string): { key: RoomKey; token: string } {
  const token = tokenPrefix + randomBytes(32).toString("base64url")
  return { key: { code: randomBytes(32).toString("base64url"), sha256: sha(token) }, token }
}

export function openRoom(host: RoomHost, key: RoomKey, rules: RoomRules): { stop(): void } {
  const sockets = new Set<ServerWebSocket<Visitor>>()
  let gone = false
  const server = Bun.serve<Visitor, never>({
    hostname: "127.0.0.1",
    port: 0,
    maxRequestBodySize: FRAME_MAX,
    fetch: async (req, srv) => {
      if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") {
        return (await serveWebFile(host.web, req, host.server())) ?? new Response(null, { status: 404 })
      }
      if (gone || !sameHash(sha(presentedToken(req, true) ?? ""), key.sha256)) {
        return new Response("unauthorized\n", { status: 401 })
      }
      const offered = (req.headers.get("sec-websocket-protocol") ?? "").split(",").map((p) => p.trim())
      const headers = offered.includes(WEB_SUBPROTOCOL) ? { "Sec-WebSocket-Protocol": WEB_SUBPROTOCOL } : undefined
      if (srv.upgrade(req, { data: { subs: new Map(), push: () => {} }, headers })) return undefined
      return new Response(null, { status: 426 })
    },
    websocket: {
      maxPayloadLength: FRAME_MAX,
      open: (ws) => {
        ws.data.push = (event, data) => void ws.send(pushEvent(event, data))
        sockets.add(ws)
      },
      close: (ws) => {
        sockets.delete(ws)
        for (const unsub of ws.data.subs.values()) unsub()
      },
      message: (ws, message) => void reply(rules, ws, typeof message === "string" ? message : message.toString("utf8")),
    },
  })
  const tunnel = host.tunnel?.(key.code, server.port ?? 0) ?? relayTunnel(host.server(), key.code, server.port ?? 0)
  return {
    stop: () => {
      for (const ws of sockets) {
        ws.data.push("guest.ended", {})
        ws.close(GONE, "sharing stopped")
      }
      gone = true
      setTimeout(() => {
        tunnel.stop()
        void server.stop()
      }, GOODBYE_MS).unref?.()
    },
  }
}

function relayTunnel(serverUrl: string, code: string, localPort: number): { stop(): void } {
  const agent = new RelayAgent({ serverUrl, code, localPort, deviceName: computerName(), quiet: true })
  agent.start()
  return agent
}

async function reply(rules: RoomRules, ws: ServerWebSocket<Visitor>, raw: string): Promise<void> {
  let id: number | null = null
  try {
    const req = parseRequest(raw, (op) => rules.ops.has(op))
    id = req.id
    ws.send(responseOk(req.id, await rules.answer(ws.data, req.op, req.args)))
  } catch (err) {
    const e = err instanceof BridgeError ? err : new BridgeError("INTERNAL", String(err))
    const code = e.code === "UNKNOWN_OP" ? "FORBIDDEN" : e.code
    const said = code.startsWith("MACHINE_") ? "this session cannot be reached right now" : e.message
    ws.send(responseError(id ?? requestIdOf(err), code, said))
    rules.refused?.(code)
  }
}
