import { type Socket, connect } from "node:net"
import { StringDecoder } from "node:string_decoder"
import { readRoveEnv } from "../compat-env.ts"
import {
  BLOCKING_RPCS,
  type CellPixelSize,
  type ChannelName,
  type ChannelPayloads,
  type DaemonEventName,
  type DaemonFrame,
  type DaemonRequestName,
  type SubscribeRole,
  frameToLine,
} from "../daemon/contracts/protocol.ts"
import { preRenameRuntimePaths } from "../daemon/infra/pre-rename-runtime.ts"
import { CURRENT_VERSION } from "../version.ts"
import { logClientError } from "./client-log.ts"
import type { DaemonRpcClient } from "./rpc.ts"

export type DaemonEventHandler = (frame: Extract<DaemonFrame, { type: "event" }>) => void

function withOwnVersion(name: DaemonRequestName, payload: unknown): unknown {
  return name === "hello" || name === "daemon.stop" ? { roveVersion: CURRENT_VERSION, ...(payload ?? {}) } : payload
}

export class RpcTimeoutError extends Error {
  constructor(name: string, timeoutMs: number) {
    super(`daemon rpc "${name}" timed out after ${timeoutMs}ms (daemon wedged?)`)
    this.name = "RpcTimeoutError"
  }
}

function rpcTimeoutMs(): number {
  const raw = readRoveEnv("RPC_TIMEOUT_MS")?.trim()
  if (raw) {
    const parsed = Number.parseInt(raw, 10)
    if (Number.isFinite(parsed)) return parsed
  }
  return 20_000
}

export class ConnectTimeoutError extends Error {
  constructor(socketPath: string, timeoutMs: number) {
    super(
      `connecting to ${socketPath} timed out after ${timeoutMs}ms — nothing accepted the connection (daemon or PTY host not listening at that address)`,
    )
    this.name = "ConnectTimeoutError"
  }
}

function connectTimeoutMs(): number {
  const raw = readRoveEnv("CONNECT_TIMEOUT_MS")?.trim()
  if (raw) {
    const parsed = Number.parseInt(raw, 10)
    if (Number.isFinite(parsed)) return parsed
  }
  return 5_000
}

export type LifecycleEvent = "close"

export class RoveDaemonClient implements DaemonRpcClient {
  private socket: Socket | null = null
  private partialLine: string[] = []
  private nextId = 1
  private readonly pending = new Map<
    string,
    { resolve: (value: unknown) => void; reject: (err: Error) => void; timer?: ReturnType<typeof setTimeout> }
  >()
  private readonly handlers = new Map<DaemonEventName | "*", Set<DaemonEventHandler>>()
  private readonly lifecycleHandlers = new Map<LifecycleEvent, Set<() => void>>()
  private connecting: Promise<void> | null = null
  private disposed = false
  private taskListInflight: Promise<unknown> | null = null

  constructor(
    readonly socketPath: string,
    private readonly from?: string,
  ) {}

  connect(): Promise<void> {
    if (this.socket) return Promise.resolve()
    if (this.disposed) return Promise.reject(new Error("daemon client disposed"))
    if (this.connecting) return this.connecting
    const p = this.openSocketWithFallback()
    this.connecting = p
    const cleanup = (): void => {
      if (this.connecting === p) this.connecting = null
    }
    p.then(cleanup, cleanup)
    return p
  }

  get isDisposed(): boolean {
    return this.disposed
  }

  close(): void {
    this.disposed = true
    this.socket?.end()
    this.socket = null
    this.failPending()
  }

  forceDisconnect(): void {
    const socket = this.socket
    if (!socket) return
    this.socket = null
    socket.destroy()
    this.failPending()
  }

  private failPending(): void {
    if (this.pending.size === 0) return
    const err = new Error("daemon connection closed")
    for (const pending of this.pending.values()) {
      if (pending.timer) clearTimeout(pending.timer)
      pending.reject(err)
    }
    this.pending.clear()
  }

  on(name: DaemonEventName | "*", handler: DaemonEventHandler): () => void {
    let set = this.handlers.get(name)
    if (!set) {
      set = new Set()
      this.handlers.set(name, set)
    }
    set.add(handler)
    return () => {
      set?.delete(handler)
      if (set?.size === 0) this.handlers.delete(name)
    }
  }

  onChannel<C extends ChannelName>(channel: C, handler: (payload: ChannelPayloads[C]) => void): () => void {
    return this.on(channel, (frame) => handler(frame.payload as ChannelPayloads[C]))
  }

  subscribe(
    opts: {
      channels?: readonly ChannelName[]
      role?: SubscribeRole
      cellPixelSize?: CellPixelSize | null
      taskDelta?: boolean
      taskPrompts?: boolean
    } = {},
  ): Promise<unknown> {
    const payload: {
      channels?: readonly ChannelName[]
      role?: SubscribeRole
      taskDelta?: boolean
      taskPrompts?: boolean
      cellPixelWidth?: number
      cellPixelHeight?: number
    } = {}
    if (opts.channels) payload.channels = opts.channels
    if (opts.role) payload.role = opts.role
    if (opts.taskDelta) payload.taskDelta = true
    if (opts.taskPrompts === false) payload.taskPrompts = false
    if (opts.cellPixelSize) {
      payload.cellPixelWidth = opts.cellPixelSize.width
      payload.cellPixelHeight = opts.cellPixelSize.height
    }
    return this.request("subscribe", payload)
  }

  onLifecycle(name: LifecycleEvent, handler: () => void): () => void {
    let set = this.lifecycleHandlers.get(name)
    if (!set) {
      set = new Set()
      this.lifecycleHandlers.set(name, set)
    }
    set.add(handler)
    return () => {
      set?.delete(handler)
      if (set?.size === 0) this.lifecycleHandlers.delete(name)
    }
  }

  request<T = unknown>(name: DaemonRequestName, payload?: unknown): Promise<T> {
    if (name !== "task.list" || Object.keys(payload ?? {}).length > 0) {
      this.taskListInflight = null
      return this.send<T>(name, payload)
    }
    if (!this.taskListInflight) {
      const p = this.send<T>(name, payload)
      this.taskListInflight = p
      const clear = (): void => {
        if (this.taskListInflight === p) this.taskListInflight = null
      }
      p.then(clear, clear)
    }
    return this.taskListInflight as Promise<T>
  }

  private async send<T>(name: DaemonRequestName, payload?: unknown): Promise<T> {
    await this.connect()
    const socket = this.socket
    if (!socket) throw new Error("daemon connection is not open")
    const id = String(this.nextId++)
    const promise = new Promise<T>((resolve, reject) => {
      const entry: {
        resolve: (value: unknown) => void
        reject: (err: Error) => void
        timer?: ReturnType<typeof setTimeout>
      } = { resolve: (value) => resolve(value as T), reject }
      const timeoutMs = rpcTimeoutMs()
      if (timeoutMs > 0 && !BLOCKING_RPCS.has(name)) {
        entry.timer = setTimeout(() => this.onRequestTimeout(id, name, timeoutMs), timeoutMs)
      }
      this.pending.set(id, entry)
    })
    socket.write(
      frameToLine({
        type: "request",
        id,
        name,
        payload: withOwnVersion(name, payload),
        ...(this.from ? { from: this.from } : {}),
      }),
    )
    return promise
  }

  private onRequestTimeout(id: string, name: DaemonRequestName, timeoutMs: number): void {
    const pending = this.pending.get(id)
    if (!pending) return
    this.pending.delete(id)
    pending.reject(new RpcTimeoutError(name, timeoutMs))
    this.forceDisconnect()
    this.emitLifecycle("close")
  }

  private async openSocketWithFallback(): Promise<void> {
    try {
      await this.openSocket(this.socketPath)
      return
    } catch (err) {
      if (!(err instanceof Error) || !("code" in err) || !["ENOENT", "ECONNREFUSED"].includes(String(err.code)))
        throw err
      for (const path of preRenameRuntimePaths(this.socketPath)) {
        if (this.disposed) throw err
        try {
          await this.openSocket(path)
          return
        } catch {}
      }
      throw err
    }
  }

  private openSocket(path: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = connect(path)
      this.socket = socket
      const timeoutMs = connectTimeoutMs()
      let timer: ReturnType<typeof setTimeout> | undefined
      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          socket.off("connect", onConnect)
          socket.off("error", onError)
          socket.destroy()
          if (this.socket === socket) this.socket = null
          reject(new ConnectTimeoutError(this.socketPath, timeoutMs))
        }, timeoutMs)
      }
      const onConnect = () => {
        if (timer) clearTimeout(timer)
        socket.off("error", onError)
        socket.on("error", () => socket.destroy())
        resolve()
      }
      const onError = (err: Error) => {
        if (timer) clearTimeout(timer)
        socket.off("connect", onConnect)
        if (this.socket === socket) {
          this.socket = null
          this.failPending()
        }
        reject(err)
      }
      socket.once("connect", onConnect)
      socket.once("error", onError)
      const decoder = new StringDecoder("utf8")
      this.partialLine = []
      socket.on("data", (chunk) => this.onData(decoder.write(chunk)))
      socket.on("close", () => this.onSocketClose(socket))
    })
  }

  private onSocketClose(which: Socket): void {
    if (this.socket !== which) return
    this.socket = null
    this.failPending()
    this.emitLifecycle("close")
  }

  private emitLifecycle(name: LifecycleEvent): void {
    for (const handler of this.lifecycleHandlers.get(name) ?? []) {
      try {
        handler()
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error(`[rove] lifecycle handler for "${name}" threw:`, err)
      }
    }
  }

  private onData(chunk: string): void {
    const [head = "", ...lines] = chunk.split("\n")
    this.partialLine.push(head)
    for (const next of lines) {
      const line = this.partialLine.join("")
      this.partialLine = [next]
      if (line.trim().length > 0) this.onLine(line)
    }
  }

  private onLine(line: string): void {
    let frame: DaemonFrame
    try {
      frame = JSON.parse(line) as DaemonFrame
    } catch (err) {
      logClientError("client-frame", err)
      return
    }
    if (frame.type === "event") {
      this.emit(frame)
      return
    }
    if (frame.type !== "response") return
    const pending = this.pending.get(frame.id)
    if (!pending) return
    this.pending.delete(frame.id)
    if (pending.timer) clearTimeout(pending.timer)
    if (frame.error) {
      const err: Error & { data?: unknown } = new Error(frame.error.message)
      if (frame.error.name) err.name = frame.error.name
      if (frame.error.data !== undefined) err.data = frame.error.data
      pending.reject(err)
    } else pending.resolve(frame.payload)
  }

  private emit(frame: Extract<DaemonFrame, { type: "event" }>): void {
    for (const handler of this.handlers.get(frame.name) ?? []) {
      try {
        handler(frame)
      } catch (err) {
        logClientError("client-event", err)
      }
    }
    for (const handler of this.handlers.get("*") ?? []) {
      try {
        handler(frame)
      } catch (err) {
        logClientError("client-event", err)
      }
    }
  }
}
