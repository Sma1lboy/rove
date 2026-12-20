import WebSocket from "ws"
import { agentUrl, heartbeat, openSocket } from "./wire.ts"

export interface RoomPeer {
  send(data: string | Uint8Array): void
  buffered(): number
  close(): void
}

export interface PeerHandler {
  onMessage(data: string | Uint8Array): void
  onClose(): void
}

export interface AgentRoomOptions {
  readonly server: string
  readonly secret: string
  readonly onPeer: (peer: RoomPeer) => PeerHandler
  readonly onState?: (state: "registered" | "down", detail?: string) => void
}

const BACKOFF_START_MS = 1_000
const BACKOFF_MAX_MS = 30_000
const TAKEN_OVER_MS = 30_000

export function startAgentRoom(opts: AgentRoomOptions): { stop(): void } {
  let stopped = false
  let ws: WebSocket | null = null
  let backoff = BACKOFF_START_MS
  let retry: ReturnType<typeof setTimeout> | null = null
  const peers = new Map<string, PeerHandler>()

  const dropPeers = (): void => {
    for (const handler of peers.values()) handler.onClose()
    peers.clear()
  }

  const connect = async (): Promise<void> => {
    if (stopped) return
    const { url, tokenHash } = await agentUrl(opts.server, opts.secret)
    if (stopped) return
    const sock = openSocket(url)
    ws = sock
    const stopBeat = heartbeat(sock)
    const frame = (value: unknown): void => {
      if (sock.readyState === WebSocket.OPEN) sock.send(JSON.stringify(value))
    }
    sock.on("open", () => frame({ t: "register", tokenHash, name: "rove-machine" }))
    sock.on("message", (data) => {
      let msg: { t?: string; id?: unknown; s?: unknown; b?: unknown }
      try {
        msg = JSON.parse(data.toString())
      } catch {
        return
      }
      const id = String(msg.id ?? "")
      if (msg.t === "registered") {
        backoff = BACKOFF_START_MS
        opts.onState?.("registered")
      } else if (msg.t === "wopen") {
        peers.get(id)?.onClose()
        let closed = false
        const peer: RoomPeer = {
          send: (out) =>
            frame(
              typeof out === "string"
                ? { t: "wmsg", id, s: out }
                : { t: "wmsg", id, b: Buffer.from(out).toString("base64") },
            ),
          buffered: () => sock.bufferedAmount,
          // Also works from inside onPeer, before the peer is registered.
          close: () => {
            if (closed) return
            closed = true
            peers.delete(id)
            frame({ t: "wclose", id, code: 1000 })
          },
        }
        const handler = opts.onPeer(peer)
        if (!closed) peers.set(id, handler)
      } else if (msg.t === "wmsg") {
        const handler = peers.get(id)
        if (typeof msg.s === "string") handler?.onMessage(msg.s)
        else if (typeof msg.b === "string") handler?.onMessage(new Uint8Array(Buffer.from(msg.b, "base64")))
      } else if (msg.t === "wclose") {
        const handler = peers.get(id)
        peers.delete(id)
        handler?.onClose()
      }
    })
    sock.on("error", () => {})
    sock.on("close", (code) => {
      stopBeat()
      if (ws !== sock) return
      ws = null
      dropPeers()
      if (stopped) return
      opts.onState?.("down", `relay closed ${code}`)
      const wait = code === 4000 ? TAKEN_OVER_MS : backoff
      backoff = Math.min(backoff * 2, BACKOFF_MAX_MS)
      retry = setTimeout(() => {
        retry = null
        void connect().catch(() => scheduleAfterFailure())
      }, wait)
      retry.unref?.()
    })
  }

  const scheduleAfterFailure = (): void => {
    if (stopped) return
    retry = setTimeout(() => void connect().catch(scheduleAfterFailure), backoff)
    retry.unref?.()
    backoff = Math.min(backoff * 2, BACKOFF_MAX_MS)
  }

  void connect().catch(scheduleAfterFailure)
  return {
    stop: () => {
      stopped = true
      if (retry) clearTimeout(retry)
      dropPeers()
      const sock = ws
      ws = null
      try {
        sock?.close(1000, "stopped")
      } catch {}
    },
  }
}
