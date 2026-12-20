import { type Socket, connect } from "node:net"
import { StringDecoder } from "node:string_decoder"
import { E2ESession } from "@hsinsekai-nanami/core"
import { homeDir } from "../../env.ts"
import { type PeerHandler, type RoomPeer, startAgentRoom } from "./agent-room.ts"
import { type HostPairing, noteHostSeen, readHostPairing, readHostPairings, removeHostPairing } from "./store.ts"
import { DATA_CHUNK, type LinkFrame, type StreamKind } from "./wire.ts"

/** Refuses a request from a paired machine, narrows its payload, or (null) lets it through as sent. */
export type RelayAuthorize = (request: {
  readonly stream: StreamKind
  readonly name: string
  readonly payload: unknown
}) => { readonly refused: string; readonly cls?: string } | { readonly payload: unknown } | null

export interface RelayHostOptions {
  readonly daemonSocket: string
  readonly ptySocket: string
  readonly authorize: RelayAuthorize
  readonly home?: string
  readonly log: (line: string) => void
  readonly onChange?: () => void
}

const MAX_STREAMS = 256
const MAX_LINE = 32 * 1024 * 1024
const HIGH_WATER = 4 * 1024 * 1024

export function startMachineRelayHost(opts: RelayHostOptions): { stop(): void; keepAlive(): boolean } {
  const home = opts.home ?? homeDir()
  const running = new Map<string, { key: string; stop(): void }>()

  const reconcile = (): void => {
    const wanted = readHostPairings(home)
    let changed = false
    for (const [id, room] of running) {
      const next = wanted[id]
      if (next && keyOf(next) === room.key) continue
      changed = true
      room.stop()
      running.delete(id)
      opts.log(`pairing ${id}: ${next ? "changed, reconnecting" : "revoked, link closed"}`)
    }
    for (const [id, pairing] of Object.entries(wanted)) {
      if (running.has(id) || !validPairing(pairing)) continue
      const room = startAgentRoom({
        server: pairing.server,
        secret: pairing.secret,
        onPeer: (peer) => servePeer(peer, id, pairing, opts, home),
        onState: (state, detail) =>
          opts.log(`pairing ${id}: ${state === "registered" ? "waiting on the relay" : `relay link down (${detail})`}`),
      })
      running.set(id, { key: keyOf(pairing), stop: room.stop })
      changed = true
    }
    if (changed) opts.onChange?.()
  }

  const timer = setInterval(reconcile, 1_000)
  timer.unref?.()
  reconcile()
  return {
    stop: () => {
      clearInterval(timer)
      for (const room of running.values()) room.stop()
      running.clear()
    },
    keepAlive: () => running.size > 0,
  }
}

function keyOf(pairing: HostPairing): string {
  return `${pairing.server}\n${pairing.secret}`
}

function validPairing(pairing: HostPairing): boolean {
  return typeof pairing.secret === "string" && pairing.secret.length >= 32 && typeof pairing.server === "string"
}

interface Stream {
  readonly sock: Socket
  readonly kind: StreamKind
  readonly decoder: StringDecoder
  pending: string
}

function servePeer(
  peer: RoomPeer,
  id: string,
  pairing: HostPairing,
  opts: RelayHostOptions,
  home: string,
): PeerHandler {
  const streams = new Map<number, Stream>()
  const from = `relay:${pairing.peerName}`
  let closed = false
  const shutdown = (): void => {
    if (closed) return
    closed = true
    for (const stream of streams.values()) stream.sock.destroy()
    streams.clear()
  }
  const send = (frame: LinkFrame): void => {
    if (!closed) void e2e.sendFrame(frame)
  }
  const reply = (sid: number, text: string): void => {
    const bytes = Buffer.from(text)
    for (let at = 0; at < bytes.length; at += DATA_CHUNK) {
      send({ t: "d", sid, b: bytes.subarray(at, at + DATA_CHUNK).toString("base64") })
    }
  }
  const drop = (sid: number, why?: string): void => {
    const stream = streams.get(sid)
    if (!stream) return
    streams.delete(sid)
    stream.sock.destroy()
    send({ t: "x", sid, ...(why ? { e: why } : {}) })
  }
  const forward = (sid: number, stream: Stream, line: string): void => {
    if (line.trim() === "") return
    let frame: { type?: unknown; id?: unknown; name?: unknown; payload?: unknown }
    try {
      frame = JSON.parse(line)
    } catch {
      drop(sid, "not a Rove request")
      return
    }
    if (frame.type !== "request" || typeof frame.id !== "string" || typeof frame.name !== "string") {
      drop(sid, "not a Rove request")
      return
    }
    const denied = opts.authorize({ stream: stream.kind, name: frame.name, payload: frame.payload })
    if (denied && "payload" in denied) frame = { ...frame, payload: denied.payload }
    else if (denied) {
      reply(
        sid,
        `${JSON.stringify({
          type: "response",
          id: frame.id,
          name: frame.name,
          error: {
            message: denied.refused,
            name: "RelayDenied",
            data: { code: "MACHINE_INBOUND_DENIED", ...(denied.cls ? { class: denied.cls } : {}) },
          },
        })}\n`,
      )
      return
    }
    if (frame.name === "api.invoke") {
      const payload = frame.payload && typeof frame.payload === "object" ? frame.payload : {}
      frame = { ...frame, payload: { ...payload, forwarded: true, from } }
    }
    stream.sock.write(`${JSON.stringify(frame)}\n`)
  }
  const open = (sid: number, kind: unknown): void => {
    const path = kind === "daemon" ? opts.daemonSocket : kind === "pty" ? opts.ptySocket : null
    if (!Number.isSafeInteger(sid) || streams.has(sid)) return
    if (!path || streams.size >= MAX_STREAMS) {
      send({ t: "x", sid, e: path ? "too many streams" : "unknown stream" })
      return
    }
    const sock = connect(path)
    const stream: Stream = { sock, kind: kind as StreamKind, decoder: new StringDecoder("utf8"), pending: "" }
    streams.set(sid, stream)
    sock.on("data", (chunk: Buffer) => {
      for (let at = 0; at < chunk.length; at += DATA_CHUNK) {
        send({ t: "d", sid, b: chunk.subarray(at, at + DATA_CHUNK).toString("base64") })
      }
      if (peer.buffered() < HIGH_WATER) return
      sock.pause()
      // ponytail: polls the relay socket's buffer; a drain event if relay throughput ever matters
      const wait = setInterval(() => {
        if (!closed && peer.buffered() >= HIGH_WATER / 4) return
        clearInterval(wait)
        if (!sock.destroyed) sock.resume()
      }, 50)
    })
    sock.on("error", () => {})
    sock.on("close", () => {
      if (streams.get(sid) === stream && streams.delete(sid)) send({ t: "x", sid })
    })
  }
  const write = (sid: number, b64: string): void => {
    const stream = streams.get(sid)
    if (!stream) return
    stream.pending += stream.decoder.write(Buffer.from(b64, "base64"))
    let nl = stream.pending.indexOf("\n")
    while (nl !== -1 && streams.get(sid) === stream) {
      const line = stream.pending.slice(0, nl)
      stream.pending = stream.pending.slice(nl + 1)
      forward(sid, stream, line)
      nl = stream.pending.indexOf("\n")
    }
    if (stream.pending.length > MAX_LINE) drop(sid, "request too large")
  }
  const onFrame = (raw: unknown): void => {
    // Checked on every frame, so a revoke stops the next keystroke, not the next reconcile.
    if (readHostPairing(id, home)?.secret !== pairing.secret) {
      shutdown()
      peer.close()
      return
    }
    const frame = raw as { t?: unknown; sid?: unknown; b?: unknown; k?: unknown }
    if (frame.t === "open") open(Number(frame.sid), frame.k)
    else if (frame.t === "d" && typeof frame.b === "string") write(Number(frame.sid), frame.b)
    else if (frame.t === "x") {
      const stream = streams.get(Number(frame.sid))
      streams.delete(Number(frame.sid))
      stream?.sock.destroy()
    } else if (frame.t === "forget") {
      opts.log(`pairing ${id}: ${pairing.peerName} removed this machine; forgetting the pairing`)
      try {
        removeHostPairing(id, home)
      } catch (err) {
        // No "forgot": the other side then says the pairing may still be here, which is true.
        opts.log(`pairing ${id}: could not forget it (${err instanceof Error ? err.message : String(err)})`)
        return
      }
      send({ t: "forgot" })
    }
  }
  const e2e = new E2ESession({
    role: "responder",
    code: pairing.secret,
    send: (data) => peer.send(data),
    onReady: () => {
      opts.log(`pairing ${id}: ${pairing.peerName} connected`)
      try {
        noteHostSeen(id, home)
      } catch {}
    },
    onFrame,
    onError: (message) => {
      opts.log(`pairing ${id}: refused a connection (${message})`)
      shutdown()
      peer.close()
    },
  })
  return { onMessage: (data) => void e2e.onMessage(data), onClose: shutdown }
}
