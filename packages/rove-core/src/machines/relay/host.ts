import { type LookupFunction, Socket, connect } from "node:net"
import { hostname } from "node:os"
import { StringDecoder } from "node:string_decoder"
import { E2ESession } from "@hsinsekai-nanami/core"
import { homeDir } from "../../env.ts"
import { isLanHost } from "../../lib/pure/preview/lan-address.ts"
import { lanIps } from "../ports/lan-lookup.ts"
import { type PeerHandler, type RoomPeer, startAgentRoom } from "./agent-room.ts"
import { EXEC_FAILED, type RunningExec, parseExecRequest, startExec } from "./exec-host.ts"
import { type HostPairing, noteHostSeen, readHostPairing, readHostPairings, removeHostPairing } from "./store.ts"
import { DATA_CHUNK, type LinkFrame, PORT_CLOSED, PORT_REFUSED, type PortRequest, type StreamKind } from "./wire.ts"

export type RelayAuthorize = (request: {
  readonly stream: StreamKind
  readonly name: string
  readonly payload: unknown
}) => { readonly refused: string; readonly cls?: string } | { readonly payload: unknown } | null

export interface RelayHostOptions {
  readonly daemonSocket: string
  readonly ptySocket: string
  readonly ensurePty?: () => Promise<unknown>
  readonly authorize: RelayAuthorize
  readonly home?: string
  readonly log: (line: string) => void
  readonly onChange?: () => void
}

const MAX_STREAMS = 256
const MAX_EXECS = 32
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

function portRequest(raw: unknown): PortRequest | null {
  const { port, address } = (raw && typeof raw === "object" ? raw : {}) as { port?: unknown; address?: unknown }
  if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65_535) return null
  if (address === "127.0.0.1" || address === "::1") return { port, address }
  return typeof address === "string" && isLanHost(address, hostname()) ? { port, address } : null
}

const lanLookup: LookupFunction = (host, { all }, done) => {
  lanIps(host).then(
    (ips) =>
      all
        ? done(
            null,
            ips.map((address) => ({ address, family: 4 })),
          )
        : done(null, ips[0] ?? "", 4),
    (err) => done(err, ""),
  )
}

interface Stream {
  readonly sock: Socket
  readonly kind: StreamKind
  readonly decoder: StringDecoder
  readonly ready: Promise<unknown>
  readonly ownPtys: Set<string>
  pending: string
}

const OWN_PTY_PREFIX = "machine-exec::"

function endStream(stream: Stream, ptySocket: string): void {
  stream.sock.destroy()
  if (stream.ownPtys.size === 0) return
  const keys = [...stream.ownPtys]
  stream.ownPtys.clear()
  const sock = new Socket()
  sock.on("error", () => {})
  sock.connect(ptySocket, () => {
    for (const key of keys) {
      sock.write(`${JSON.stringify({ type: "request", id: key, name: "pty.kill", payload: { key } })}\n`)
    }
    setTimeout(() => sock.destroy(), 2_000).unref?.()
  })
}

function servePeer(
  peer: RoomPeer,
  id: string,
  pairing: HostPairing,
  opts: RelayHostOptions,
  home: string,
): PeerHandler {
  const streams = new Map<number, Stream>()
  const execs = new Map<number, RunningExec>()
  const ports = new Map<number, Socket>()
  const from = `relay:${pairing.peerName}`
  let closed = false
  const shutdown = (): void => {
    if (closed) return
    closed = true
    for (const stream of streams.values()) endStream(stream, opts.ptySocket)
    streams.clear()
    for (const exec of execs.values()) exec.kill()
    execs.clear()
    for (const sock of ports.values()) sock.destroy()
    ports.clear()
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
    endStream(stream, opts.ptySocket)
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
    const key = (frame.payload as { key?: unknown } | null)?.key
    if (stream.kind === "pty" && typeof key === "string" && key.startsWith(OWN_PTY_PREFIX)) {
      if (frame.name === "pty.open" || frame.name === "pty.openChecked") stream.ownPtys.add(key)
    }
    if (frame.name === "api.invoke") {
      const payload = frame.payload && typeof frame.payload === "object" ? frame.payload : {}
      frame = { ...frame, payload: { ...payload, forwarded: true, from } }
    }
    const request = `${JSON.stringify({ ...frame, from })}\n`
    void stream.ready.then(() => stream.sock.destroyed || stream.sock.write(request))
  }
  const exec = (sid: number, raw: unknown): void => {
    if (!Number.isSafeInteger(sid) || streams.has(sid) || execs.has(sid)) return
    const req = parseExecRequest(raw)
    const denied = req ? opts.authorize({ stream: "exec", name: "exec", payload: req }) : null
    const refused = !req
      ? "not a command"
      : denied && "refused" in denied
        ? denied.refused
        : execs.size >= MAX_EXECS
          ? "too many commands running"
          : null
    if (!req || refused) {
      send({ t: "x", sid, e: refused ?? "not a command", code: EXEC_FAILED })
      return
    }
    opts.log(`pairing ${id}: ${pairing.peerName} runs a command in ${req.cwd ?? "~"}`)
    let ended = false
    // biome-ignore lint/style/useConst: `exit` can fire inside startExec, before a const would be initialised
    let running: RunningExec | undefined
    running = startExec(req, {
      data: (chunk, stderr) => {
        for (let at = 0; at < chunk.length; at += DATA_CHUNK) {
          const b = chunk.subarray(at, at + DATA_CHUNK).toString("base64")
          send(stderr ? { t: "d", sid, b, c: 2 } : { t: "d", sid, b })
        }
      },
      exit: (code, why) => {
        if (ended) return
        ended = true
        if (running && execs.get(sid) === running) execs.delete(sid)
        send({ t: "x", sid, code, ...(why ? { e: why } : {}) })
      },
      congested: () => peer.buffered() >= HIGH_WATER,
    })
    if (!ended) execs.set(sid, running)
  }
  const carry = (sid: number, sock: Socket): void => {
    sock.on("data", (chunk: Buffer) => {
      for (let at = 0; at < chunk.length; at += DATA_CHUNK) {
        send({ t: "d", sid, b: chunk.subarray(at, at + DATA_CHUNK).toString("base64") })
      }
      if (peer.buffered() < HIGH_WATER) return
      sock.pause()
      const wait = setInterval(() => {
        if (!closed && peer.buffered() >= HIGH_WATER / 4) return
        clearInterval(wait)
        if (!sock.destroyed) sock.resume()
      }, 50)
    })
  }
  const openPort = (sid: number, raw: unknown): void => {
    if (!Number.isSafeInteger(sid) || streams.has(sid) || execs.has(sid) || ports.has(sid)) return
    const to = portRequest(raw)
    const denied = to ? opts.authorize({ stream: "port", name: "port.open", payload: to }) : null
    const refused = !to
      ? PORT_REFUSED
      : denied && "refused" in denied
        ? denied.refused
        : ports.size >= MAX_STREAMS
          ? "too many streams"
          : null
    if (!to || refused) {
      send({ t: "x", sid, e: refused ?? PORT_REFUSED })
      return
    }
    const sock = connect({ port: to.port, host: to.address, lookup: lanLookup })
    let up = false
    ports.set(sid, sock)
    sock.on("connect", () => {
      up = true
    })
    carry(sid, sock)
    sock.on("error", () => {})
    sock.on("close", () => {
      if (ports.get(sid) !== sock) return
      ports.delete(sid)
      send({ t: "x", sid, ...(up ? {} : { e: PORT_CLOSED }) })
    })
  }
  const open = (sid: number, kind: unknown): void => {
    const path = kind === "daemon" ? opts.daemonSocket : kind === "pty" ? opts.ptySocket : null
    if (!Number.isSafeInteger(sid) || streams.has(sid)) return
    if (!path || streams.size >= MAX_STREAMS) {
      send({ t: "x", sid, e: path ? "too many streams" : "unknown stream" })
      return
    }
    const sock = new Socket()
    const terminals = kind === "pty" && opts.authorize({ stream: "pty", name: "pty.open", payload: {} }) === null
    const ready = (terminals && opts.ensurePty ? opts.ensurePty() : Promise.resolve()).then(
      () => new Promise<void>((done) => sock.destroyed || sock.connect(path, done)),
      () => drop(sid, "the terminal host did not start"),
    )
    const stream: Stream = {
      sock,
      kind: kind as StreamKind,
      decoder: new StringDecoder("utf8"),
      pending: "",
      ready,
      ownPtys: new Set(),
    }
    streams.set(sid, stream)
    carry(sid, sock)
    sock.on("error", () => {})
    sock.on("close", () => {
      if (streams.get(sid) !== stream) return
      streams.delete(sid)
      endStream(stream, opts.ptySocket)
      send({ t: "x", sid })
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
    if (readHostPairing(id, home)?.secret !== pairing.secret) {
      shutdown()
      peer.close()
      return
    }
    const frame = raw as { t?: unknown; sid?: unknown; b?: unknown; k?: unknown; x?: unknown; p?: unknown }
    const running = execs.get(Number(frame.sid))
    const port = ports.get(Number(frame.sid))
    if (frame.t === "open" && frame.k === "port") openPort(Number(frame.sid), frame.p)
    else if (port && frame.t === "d" && typeof frame.b === "string") port.write(Buffer.from(frame.b, "base64"))
    else if (port && frame.t === "x") {
      ports.delete(Number(frame.sid))
      port.destroy()
    } else if (frame.t === "open" && frame.k === "exec") exec(Number(frame.sid), frame.x)
    else if (frame.t === "open") open(Number(frame.sid), frame.k)
    else if (running && frame.t === "d" && typeof frame.b === "string") running.write(Buffer.from(frame.b, "base64"))
    else if (running && frame.t === "eof") running.end()
    else if (running && frame.t === "x") running.kill()
    else if (frame.t === "d" && typeof frame.b === "string") write(Number(frame.sid), frame.b)
    else if (frame.t === "x") {
      const stream = streams.get(Number(frame.sid))
      streams.delete(Number(frame.sid))
      if (stream) endStream(stream, opts.ptySocket)
    } else if (frame.t === "forget") {
      opts.log(`pairing ${id}: ${pairing.peerName} removed this machine; forgetting the pairing`)
      try {
        removeHostPairing(id, home)
      } catch (err) {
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
