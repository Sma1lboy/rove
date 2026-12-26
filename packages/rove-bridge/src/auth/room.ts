import { createHash, randomBytes, timingSafeEqual } from "node:crypto"
import { RelayAgent } from "@hsinsekai-nanami/agent"
import type { ServerWebSocket } from "bun"
import { computerName } from "../computer-name.ts"
import { sendOrEnd } from "../transport/outgoing.ts"
import {
  BRIDGE_PROTOCOL_VERSION,
  BridgeError,
  parseRequest,
  pushEvent,
  requestIdOf,
  responseError,
  responseOk,
} from "../transport/protocol.ts"
import { type WebRoot, serveWebFile } from "../transport/web-static.ts"
import { WEB_SUBPROTOCOL, presentedToken } from "./auth.ts"

const GONE = 4401
const COME_BACK = 1012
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
  hold(key: string, stop: () => void): void
  release(key: string): void
  push(event: string, data: unknown): void
  sendAway(): void
}

interface Seat extends Visitor {
  leave(): void
}

function seat(push: Visitor["push"], sendAway: Visitor["sendAway"]): Seat {
  const held = new Map<string, () => void>()
  let left = false
  const release = (key: string): void => {
    held.get(key)?.()
    held.delete(key)
  }
  return {
    push,
    sendAway,
    release,
    hold: (key, stop) => {
      if (left) return stop()
      release(key)
      held.set(key, stop)
    },
    leave: () => {
      left = true
      for (const key of [...held.keys()]) release(key)
    },
  }
}

export interface RoomRules {
  readonly ops: ReadonlySet<string>
  readonly frameMax?: number
  readonly unsentMax?: number
  answer(visitor: Visitor, op: string, args: Readonly<Record<string, unknown>>, id: number): Promise<unknown>
  admits?(): boolean
  refused?(code: string): void
}

export interface Room {
  readonly visitors: number
  broadcast(event: string, data: unknown): void
  hangUp(): void
  stop(): void
}

interface Connection {
  seat: Seat
}

const nothing = (): void => {}
const sha = (token: string): string => createHash("sha256").update(token).digest("hex")

function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

export const roomHello = (roveVersion: string) => ({
  protocol: BRIDGE_PROTOCOL_VERSION,
  roveVersion,
  host: "",
  name: computerName(),
  peer: { surface: "web", local: false },
})

export function newRoomKey(tokenPrefix: string): { key: RoomKey; token: string } {
  const token = tokenPrefix + randomBytes(32).toString("base64url")
  return { key: { code: randomBytes(32).toString("base64url"), sha256: sha(token) }, token }
}

export function openRoom(host: RoomHost, key: RoomKey, rules: RoomRules): Room {
  const sockets = new Set<ServerWebSocket<Connection>>()
  let gone = false
  const server = Bun.serve<Connection, never>({
    hostname: "127.0.0.1",
    port: 0,
    maxRequestBodySize: FRAME_MAX,
    fetch: async (req, srv) => {
      if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") {
        return (await serveWebFile(host.web, req, host.server())) ?? new Response(null, { status: 404 })
      }
      if (gone || rules.admits?.() === false || !sameHash(sha(presentedToken(req, true) ?? ""), key.sha256)) {
        return new Response("unauthorized\n", { status: 401 })
      }
      const offered = (req.headers.get("sec-websocket-protocol") ?? "").split(",").map((p) => p.trim())
      const headers = offered.includes(WEB_SUBPROTOCOL) ? { "Sec-WebSocket-Protocol": WEB_SUBPROTOCOL } : undefined
      if (srv.upgrade(req, { data: { seat: seat(nothing, nothing) }, headers })) return undefined
      return new Response(null, { status: 426 })
    },
    websocket: {
      maxPayloadLength: rules.frameMax ?? FRAME_MAX,
      ...(rules.unsentMax ? { backpressureLimit: rules.unsentMax, closeOnBackpressureLimit: true } : {}),
      open: (ws) => {
        ws.data.seat = seat(
          (event, data) => sendOrEnd(ws, pushEvent(event, data)),
          () => ws.close(COME_BACK, "come back"),
        )
        sockets.add(ws)
      },
      close: (ws) => {
        sockets.delete(ws)
        ws.data.seat.leave()
      },
      message: (ws, message) => {
        if (!gone) void reply(rules, ws, typeof message === "string" ? message : message.toString("utf8"))
      },
    },
  })
  const tunnel = host.tunnel?.(key.code, server.port ?? 0) ?? relayTunnel(host.server(), key.code, server.port ?? 0)
  return {
    get visitors() {
      return sockets.size
    },
    broadcast: (event, data) => {
      if (gone) return
      for (const ws of sockets) ws.data.seat.push(event, data)
    },
    hangUp: () => {
      for (const ws of sockets) ws.data.seat.sendAway()
    },
    stop: () => {
      for (const ws of sockets) {
        ws.data.seat.push("guest.ended", {})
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

async function reply(rules: RoomRules, ws: ServerWebSocket<Connection>, raw: string): Promise<void> {
  let id: number | null = null
  try {
    const req = parseRequest(raw, (op) => rules.ops.has(op))
    id = req.id
    sendOrEnd(ws, responseOk(req.id, await rules.answer(ws.data.seat, req.op, req.args, req.id)))
  } catch (err) {
    const e = err instanceof BridgeError ? err : new BridgeError("INTERNAL", String(err))
    const code = e.code === "UNKNOWN_OP" ? "FORBIDDEN" : e.code
    const said = code.startsWith("MACHINE_") ? "this session cannot be reached right now" : e.message
    sendOrEnd(ws, responseError(id ?? requestIdOf(err), code, said, code.startsWith("SPACE_") ? e.detail : undefined))
    rules.refused?.(code)
  }
}
