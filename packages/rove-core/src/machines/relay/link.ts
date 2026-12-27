import { mkdirSync, rmSync } from "node:fs"
import { type Server, type Socket, createServer } from "node:net"
import { E2ESession } from "@hsinsekai-nanami/core"
import WebSocket from "ws"
import { homeDir } from "../../env.ts"
import type { MachineConfig } from "../registry.ts"
import { localDaemonSocketPath, localPtySocketPath, machineSocketDir, sweepDeadSockets } from "../ssh-args.ts"
import { daemonAnswers } from "../stdio-forward.ts"
import { readLink } from "./store.ts"
import {
  DATA_CHUNK,
  type ExecRequest,
  type LinkFrame,
  type PortRequest,
  type StreamKind,
  clientUrl,
  heartbeat,
  openSocket,
  wireMessage,
} from "./wire.ts"

const READY_TIMEOUT_MS = 20_000
const HIGH_WATER = 4 * 1024 * 1024
const IDLE_CLOSE_MS = 1_500
const EXEC_FAILED = 255

export interface ExecHandlers {
  readonly data: (chunk: Buffer, stderr: boolean) => void
  readonly exit: (code: number, why?: string) => void
}

export interface ExecControl {
  write(chunk: Buffer): void
  end(): void
  kill(): void
  congested(): boolean
}

export class RelayLink {
  private ws: WebSocket | null = null
  private session: E2ESession | null = null
  private ready: Promise<boolean> | null = null
  private readonly streams = new Map<number, Socket>()
  private readonly answered = new Map<number, () => void>()
  private readonly ended = new Map<number, (why: string) => void>()
  private readonly execs = new Map<number, ExecHandlers>()
  private nextSid = 1
  private forgot: (() => void) | null = null
  private idle: ReturnType<typeof setTimeout> | null = null
  private asking = 0
  private epoch = 0
  private established = false
  idleCloseMs = IDLE_CLOSE_MS

  constructor(
    private readonly server: string,
    private readonly secret: string,
  ) {}

  connect(): Promise<boolean> {
    this.ready ??= this.open().catch(() => {
      this.ready = null
      return false
    })
    return this.ready
  }

  async ask(run: () => Promise<boolean>, signal?: AbortSignal): Promise<boolean> {
    if (signal?.aborted) return false
    this.asking++
    const giveUp = (): void => {
      signal?.removeEventListener("abort", giveUp)
      if (--this.asking === 0 && signal?.aborted && !this.established) this.close()
    }
    signal?.addEventListener("abort", giveUp)
    try {
      return await run()
    } finally {
      if (!signal?.aborted) giveUp()
    }
  }

  private async open(): Promise<boolean> {
    const epoch = this.epoch
    const url = await clientUrl(this.server, this.secret)
    if (epoch !== this.epoch) return false
    return new Promise<boolean>((resolve) => {
      const sock = openSocket(url)
      this.ws = sock
      const stopBeat = heartbeat(sock)
      const timer = setTimeout(() => sock.terminate(), READY_TIMEOUT_MS)
      const session = new E2ESession({
        role: "initiator",
        code: this.secret,
        send: (data) => {
          if (sock.readyState === WebSocket.OPEN) sock.send(data)
        },
        onReady: () => {
          clearTimeout(timer)
          this.established = true
          resolve(true)
        },
        onFrame: (frame) => this.onFrame(frame as LinkFrame),
        onError: () => sock.terminate(),
      })
      this.session = session
      sock.on("open", () => void session.start())
      sock.on("message", (data, binary) => void session.onMessage(wireMessage(data, binary)))
      sock.on("error", () => {})
      sock.on("close", () => {
        stopBeat()
        clearTimeout(timer)
        resolve(false)
        if (this.ws !== sock) return
        this.ws = null
        this.established = false
        this.session = null
        this.ready = null
        for (const local of this.streams.values()) local.destroy()
        this.streams.clear()
        this.failExecs()
      })
    })
  }

  private onFrame(frame: LinkFrame): void {
    const exec = "sid" in frame ? this.execs.get(frame.sid) : undefined
    if (exec && frame.t === "d") exec.data(Buffer.from(frame.b, "base64"), frame.c === 2)
    else if (exec && frame.t === "x") {
      this.execs.delete(frame.sid)
      exec.exit(frame.code ?? EXEC_FAILED, frame.e)
      this.closeWhenIdle()
    } else if (frame.t === "forgot") this.forgot?.()
    else if (frame.t === "d") {
      this.answered.get(frame.sid)?.()
      this.answered.delete(frame.sid)
      this.streams.get(frame.sid)?.write(Buffer.from(frame.b, "base64"))
    } else if (frame.t === "x") {
      const local = this.streams.get(frame.sid)
      this.streams.delete(frame.sid)
      const over = this.ended.get(frame.sid)
      if (over && this.ended.delete(frame.sid)) {
        over(frame.e ?? "")
        return void local?.end()
      }
      local?.destroy()
    }
  }

  async attach(kind: "daemon" | "pty", local: Socket): Promise<void>
  async attach(
    kind: "port",
    local: Socket,
    to: PortRequest,
    over: (why: string | null) => void,
    heard: () => void,
  ): Promise<void>
  async attach(
    kind: StreamKind,
    local: Socket,
    to?: PortRequest,
    over?: (why: string | null) => void,
    heard?: () => void,
  ): Promise<void> {
    local.pause()
    local.on("error", () => {})
    const session = (await this.connect()) ? this.session : null
    if (!session || local.destroyed) {
      if (!session) over?.(null)
      return void local.destroy()
    }
    const sid = this.nextSid++
    if (this.idle) clearTimeout(this.idle)
    this.idle = null
    this.streams.set(sid, local)
    if (over) {
      this.ended.set(sid, over)
      if (heard) this.answered.set(sid, heard)
      local.on("close", () => {
        this.answered.delete(sid)
        if (this.ended.delete(sid) && !this.established) over(null)
      })
    }
    const send = (frame: LinkFrame): void => void session.sendFrame(frame)
    send({ t: "open", sid, k: kind, ...(to ? { p: to } : {}) })
    local.on("data", (chunk: Buffer) => {
      for (let at = 0; at < chunk.length; at += DATA_CHUNK) {
        send({ t: "d", sid, b: chunk.subarray(at, at + DATA_CHUNK).toString("base64") })
      }
      this.throttle(local)
    })
    local.on("close", () => {
      if (this.streams.get(sid) === local && this.streams.delete(sid)) send({ t: "x", sid })
      this.closeWhenIdle()
    })
    local.resume()
  }

  private failExecs(): void {
    const running = [...this.execs.values()]
    this.execs.clear()
    for (const exec of running) exec.exit(EXEC_FAILED, "the relay link dropped before the command finished")
  }

  async exec(req: ExecRequest, on: ExecHandlers): Promise<ExecControl> {
    const session = (await this.connect()) ? this.session : null
    const off: ExecControl = { write: () => {}, end: () => {}, kill: () => {}, congested: () => false }
    if (!session) {
      on.exit(EXEC_FAILED, "that computer does not answer through the relay")
      return off
    }
    const sid = this.nextSid++
    if (this.idle) clearTimeout(this.idle)
    this.idle = null
    this.execs.set(sid, on)
    const send = (frame: LinkFrame): void => {
      if (this.execs.get(sid) === on) void session.sendFrame(frame)
    }
    send({ t: "open", sid, k: "exec", x: req })
    return {
      write: (chunk) => {
        for (let at = 0; at < chunk.length; at += DATA_CHUNK) {
          send({ t: "d", sid, b: chunk.subarray(at, at + DATA_CHUNK).toString("base64") })
        }
      },
      end: () => send({ t: "eof", sid }),
      kill: () => {
        send({ t: "x", sid })
        this.execs.delete(sid)
        this.closeWhenIdle()
      },
      congested: () => (this.ws?.bufferedAmount ?? 0) >= HIGH_WATER,
    }
  }

  private closeWhenIdle(): void {
    if (this.streams.size > 0 || this.execs.size > 0 || this.idle) return
    this.idle = setTimeout(() => {
      this.idle = null
      if (this.streams.size === 0 && this.execs.size === 0) this.close()
    }, this.idleCloseMs)
  }

  private throttle(local: Socket): void {
    const ws = this.ws
    if (!ws || ws.bufferedAmount < HIGH_WATER) return
    local.pause()
    const wait = setInterval(() => {
      if (this.ws === ws && ws.bufferedAmount >= HIGH_WATER / 4) return
      clearInterval(wait)
      if (!local.destroyed) local.resume()
    }, 50)
  }

  async forget(timeoutMs = 10_000): Promise<boolean> {
    if (!(await this.connect()) || !this.session) return false
    const acked = new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), timeoutMs)
      this.forgot = () => {
        clearTimeout(timer)
        resolve(true)
      }
    })
    await this.session.sendFrame({ t: "forget" })
    return acked
  }

  close(): void {
    if (this.idle) clearTimeout(this.idle)
    this.idle = null
    const sock = this.ws
    const established = this.established
    this.epoch++
    this.established = false
    this.ws = null
    this.ready = null
    for (const local of this.streams.values()) local.destroy()
    this.streams.clear()
    this.failExecs()
    if (established) sock?.close(1000)
    else sock?.terminate()
  }
}

const forwards = new Map<string, { link: RelayLink; servers: Server[]; paths: string[]; owner: string }>()

let exitHooked = false
function removeOwnSocketsOnExit(): void {
  if (exitHooked) return
  exitHooked = true
  process.once("exit", () => {
    for (const held of forwards.values()) for (const path of held.paths) rmSync(path, { force: true })
  })
}

export async function ensureRelayForwards(
  alias: string,
  config: MachineConfig,
  home = homeDir(),
  signal?: AbortSignal,
  idleCloseMs?: number,
): Promise<boolean> {
  const key = `${home}\n${alias}`
  const creds = config.relay ? readLink(config.relay.id, home) : null
  const owner = creds && config.relay ? `${config.relay.id}\n${creds.server}\n${creds.secret}` : ""
  const daemonPath = localDaemonSocketPath(alias, home, config)
  const held = forwards.get(key)
  if (held && held.owner === owner) {
    if (idleCloseMs) held.link.idleCloseMs = idleCloseMs
    return held.link.ask(() => daemonAnswers(daemonPath, signal), signal)
  }
  if (held) stopRelayForwards(alias, home)
  if (!creds) return false
  const dir = machineSocketDir(alias, home)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  sweepDeadSockets(dir)
  removeOwnSocketsOnExit()
  const link = new RelayLink(creds.server, creds.secret)
  if (idleCloseMs) link.idleCloseMs = idleCloseMs
  const paths = [daemonPath, localPtySocketPath(alias, home, config)]
  const servers: Server[] = []
  forwards.set(key, { link, servers, paths, owner })
  try {
    for (const [path, kind] of [
      [paths[0], "daemon"],
      [paths[1], "pty"],
    ] as const) {
      const server = createServer({ pauseOnConnect: true }, (conn) => void link.attach(kind, conn))
      servers.push(server)
      rmSync(path, { force: true })
      server.unref()
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject)
        server.listen(path, () => resolve())
      })
    }
  } catch {
    stopRelayForwards(alias, home)
    return false
  }
  return link.ask(() => daemonAnswers(daemonPath, signal), signal)
}

export function relayLinkTo(alias: string, home = homeDir()): RelayLink | null {
  return forwards.get(`${home}\n${alias}`)?.link ?? null
}

export function stopRelayForwards(alias: string, home = homeDir()): void {
  const key = `${home}\n${alias}`
  const held = forwards.get(key)
  if (!held) return
  forwards.delete(key)
  for (const server of held.servers) server.close()
  for (const path of held.paths) rmSync(path, { force: true })
  held.link.close()
}
