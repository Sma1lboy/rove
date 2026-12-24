import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { type Socket, createConnection } from "node:net"
import { homedir, tmpdir } from "node:os"
import { basename, dirname, join } from "node:path"

const SOCKET_PATH_LIMIT = 100
const ROVE_DIR = ".rove"

export interface DirectPtySessionInfo {
  readonly key: string
  readonly cwd: string
  readonly alive: boolean
  readonly restored?: boolean
  readonly pid?: number | null
  readonly cols?: number
  readonly rows?: number
}

export interface DirectPtyOpenResult {
  readonly replay: string
  readonly alive: boolean
  readonly pid?: number | null
  readonly offset?: number
  readonly cols?: number
  readonly rows?: number
}

interface RawFrame {
  readonly type: "request" | "response" | "event"
  readonly id?: string
  readonly name?: string
  readonly payload?: unknown
  readonly error?: { readonly code?: string; readonly message?: string }
}

function pidIsLive(pidPath: string): boolean {
  try {
    const pid = Number.parseInt(readFileSync(pidPath, "utf8").trim(), 10)
    if (!Number.isInteger(pid) || pid <= 1) return false
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function fitSocketPath(naturalPath: string, homeDir: string, role: string): string {
  if (Buffer.byteLength(naturalPath, "utf8") <= SOCKET_PATH_LIMIT) return naturalPath
  const tag = createHash("sha1").update(homeDir).digest("hex").slice(0, 8)
  return join(tmpdir(), `rove-${tag}-${role}.sock`)
}

function liveEndpoint(pidPath: string): string | null {
  if (!pidIsLive(pidPath)) return null
  try {
    const ep = join(dirname(pidPath), `${basename(pidPath).replace(/\.pid$/, "")}.endpoint`)
    const recorded = readFileSync(ep, "utf8").trim()
    return recorded.length > 0 && existsSync(dirname(recorded)) ? recorded : null
  } catch {
    return null
  }
}

export function resolvePtyHostSocketPath(env: NodeJS.ProcessEnv = process.env): string | null {
  if (process.platform === "win32") return null
  const override = env.ROVE_PTY_SOCKET_PATH?.trim()
  if (override) return override
  const explicitHome = env.ROVE_HOME_DIR?.trim()
  if (explicitHome) {
    return fitSocketPath(join(explicitHome, ROVE_DIR, "pty.sock"), explicitHome, "pty")
  }
  const home = homedir()
  const pidPath = env.ROVE_PTY_PID_PATH?.trim() || join(home, ROVE_DIR, "pty.pid")
  const live = liveEndpoint(pidPath)
  if (live) return live
  const runtimeDir = env.XDG_RUNTIME_DIR?.trim()
  if (runtimeDir) {
    return fitSocketPath(join(runtimeDir, "rove-pty.sock"), runtimeDir, "pty")
  }
  return fitSocketPath(join(home, ROVE_DIR, "pty.sock"), home, "pty")
}

class FramedSocket {
  private socket: Socket | null = null
  private connecting: Promise<void> | null = null
  private buffer = ""
  private nextId = 1
  private readonly pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
  private closed = false

  constructor(
    private readonly socketPath: string,
    private readonly onEvent?: (name: string, payload: unknown) => void,
    private readonly onClose?: () => void,
  ) {}

  async connect(): Promise<void> {
    if (this.closed) throw new Error("CLOSED")
    if (this.socket && !this.socket.destroyed) return
    if (this.connecting) return this.connecting
    this.connecting = new Promise<void>((resolve, reject) => {
      const sock = createConnection(this.socketPath)
      let settled = false
      const fail = (err: Error) => {
        if (!settled) {
          settled = true
          this.connecting = null
          reject(err)
        }
      }
      sock.once("connect", () => {
        if (this.closed) {
          sock.destroy()
          fail(new Error("CLOSED"))
          return
        }
        settled = true
        this.socket = sock
        this.connecting = null
        resolve()
      })
      sock.once("error", (err) => fail(err))
      sock.on("data", (chunk: Buffer) => this.handleChunk(chunk))
      sock.on("close", () => {
        if (this.socket === sock) this.socket = null
        this.connecting = null
        for (const p of this.pending.values()) p.reject(new Error("SOCKET_CLOSED"))
        this.pending.clear()
        this.buffer = ""
        if (!this.closed) this.onClose?.()
      })
    })
    return this.connecting
  }

  isLive(): boolean {
    return !this.closed && ((this.socket !== null && !this.socket.destroyed) || this.connecting !== null)
  }

  private handleChunk(chunk: Buffer): void {
    const text = this.buffer.length > 0 ? this.buffer + chunk.toString("utf8") : chunk.toString("utf8")
    let start = 0
    let idx = text.indexOf("\n", start)
    if (idx === -1) {
      this.buffer = text
      return
    }
    while (idx !== -1) {
      if (idx > start) this.handleLine(text.slice(start, idx))
      start = idx + 1
      idx = text.indexOf("\n", start)
    }
    this.buffer = start < text.length ? text.slice(start) : ""
  }

  private handleLine(line: string): void {
    let frame: RawFrame
    try {
      frame = JSON.parse(line) as RawFrame
    } catch {
      return
    }
    if (frame.type === "event" && frame.name) {
      this.onEvent?.(frame.name, frame.payload)
      return
    }
    if (frame.type === "response" && frame.id) {
      const p = this.pending.get(frame.id)
      if (!p) return
      this.pending.delete(frame.id)
      if (frame.error) p.reject(new Error(frame.error.message ?? frame.error.code ?? "PTY_ERROR"))
      else p.resolve(frame.payload)
    }
  }

  async request<T = unknown>(name: string, payload?: unknown): Promise<T> {
    await this.connect()
    const sock = this.socket
    if (!sock || sock.destroyed) throw new Error("NOT_CONNECTED")
    const id = String(this.nextId++)
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: (v) => resolve(v as T), reject })
      sock.write(`${JSON.stringify({ type: "request", id, name, payload })}\n`)
    })
  }

  sendFast(name: string, payload: unknown, onReply?: (reply: unknown) => void): boolean {
    const sock = this.socket
    if (!sock || sock.destroyed) return false
    const id = String(this.nextId++)
    if (onReply) this.pending.set(id, { resolve: onReply, reject: () => {} })
    sock.write(`${JSON.stringify({ type: "request", id, name, payload })}\n`)
    return true
  }

  close(): void {
    this.closed = true
    const sock = this.socket
    this.socket = null
    this.connecting = null
    for (const p of this.pending.values()) p.reject(new Error("CLOSED"))
    this.pending.clear()
    if (sock && !sock.destroyed) sock.destroy()
  }
}

export interface DirectPtyStreamHandle {
  readonly key: string
  readonly openResult: DirectPtyOpenResult
  close(): void
}

export interface DirectPtyStreamCallbacks {
  onData(dataBase64: string): void
  onExit(code: number | null): void
  onClose(): void
}

export class PtyDirectClient {
  private control: FramedSocket | null = null
  private cachedSocketPath: string | null = null
  private readonly streams = new Set<FramedSocket>()
  private disposed = false

  private resolveSocketPath(): string | null {
    if (this.cachedSocketPath) return this.cachedSocketPath
    const socketPath = resolvePtyHostSocketPath()
    if (!socketPath || !existsSync(socketPath)) return null
    this.cachedSocketPath = socketPath
    return socketPath
  }

  private invalidateSocket(sock?: FramedSocket): void {
    if (!sock || this.control === sock) this.control = null
    this.cachedSocketPath = null
  }

  private ensureControl(): FramedSocket | null {
    if (this.disposed) return null
    if (this.control?.isLive()) return this.control
    const socketPath = this.resolveSocketPath()
    if (!socketPath) return null
    if (this.control) return this.control
    const ctrl = new FramedSocket(socketPath, undefined, () => this.invalidateSocket(ctrl))
    this.control = ctrl
    return ctrl
  }

  prewarm(): void {
    const ctrl = this.ensureControl()
    if (!ctrl) return
    void ctrl.connect().catch(() => this.invalidateSocket(ctrl))
  }

  async findLiveSession(key: string): Promise<DirectPtySessionInfo | null> {
    const ctrl = this.ensureControl()
    if (!ctrl) return null
    try {
      const res = await ctrl.request<{ sessions?: readonly DirectPtySessionInfo[] }>("pty.list")
      const hit = res.sessions?.find((s) => s.key === key)
      return hit?.alive ? hit : null
    } catch {
      this.invalidateSocket(ctrl)
      return null
    }
  }

  async openStream(
    key: string,
    cwd: string,
    cols: number,
    rows: number,
    callbacks: DirectPtyStreamCallbacks,
  ): Promise<DirectPtyStreamHandle | null> {
    if (this.disposed) return null
    const socketPath = this.resolveSocketPath()
    if (!socketPath) return null
    let closed = false
    const sock = new FramedSocket(
      socketPath,
      (name, payload) => {
        if (closed || !payload || typeof payload !== "object") return
        const p = payload as { key?: string; data?: string; code?: number | null }
        if (p.key !== key) return
        if (name === "pty.data" && typeof p.data === "string") callbacks.onData(p.data)
        else if (name === "pty.exit") callbacks.onExit(typeof p.code === "number" ? p.code : null)
      },
      () => {
        this.streams.delete(sock)
        if (!closed) {
          this.cachedSocketPath = null
          callbacks.onClose()
        }
      },
    )
    this.streams.add(sock)
    try {
      await sock.connect()
      const openResult = await sock.request<DirectPtyOpenResult>("pty.open", {
        key,
        cwd,
        cols,
        rows,
      })
      return {
        key,
        openResult,
        close: () => {
          if (closed) return
          closed = true
          this.streams.delete(sock)
          void sock
            .request("pty.detach", { key })
            .catch(() => {})
            .finally(() => sock.close())
        },
      }
    } catch {
      closed = true
      this.streams.delete(sock)
      this.cachedSocketPath = null
      sock.close()
      return null
    }
  }

  write(key: string, data: string, onReply?: (written: boolean) => void): boolean {
    const ctrl = this.ensureControl()
    if (!ctrl) return false
    const answered = (reply: unknown) => onReply?.((reply as { written?: boolean } | undefined)?.written !== false)
    if (ctrl.sendFast("pty.write", { key, data }, answered)) return true
    void ctrl.request("pty.write", { key, data }).then(answered, () => this.invalidateSocket(ctrl))
    return true
  }

  resize(key: string, cols: number, rows: number): void {
    const ctrl = this.ensureControl()
    if (!ctrl) return
    if (ctrl.sendFast("pty.resize", { key, cols, rows })) return
    void ctrl.request("pty.resize", { key, cols, rows }).catch(() => this.invalidateSocket(ctrl))
  }

  dispose(): void {
    this.disposed = true
    this.control?.close()
    this.control = null
    this.cachedSocketPath = null
    for (const s of [...this.streams]) s.close()
    this.streams.clear()
  }
}
