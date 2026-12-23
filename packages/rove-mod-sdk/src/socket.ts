/**
 * Newline-delimited JSON client for the daemon unix socket — the push
 * surface the CLI can't give you (live channels). Request names/payloads:
 * rove-daemon protocol.ts; channel payloads are host-versioned `unknown`.
 */

import { type Socket, createConnection } from "node:net"
import type { ApiEnvelope, ApiParams, DaemonFrame } from "./contract.ts"

export interface RoveSocketOptions {
  /** Defaults to `process.env.ROVE_SOCKET_PATH`. */
  readonly socketPath?: string
}

type Pending = { resolve: (payload: unknown) => void; reject: (err: Error) => void }
type Connection = {
  socket: Socket
  buffer: string
  pending: Map<string, Pending>
  rejectConnect: (err: Error) => void
}

/** What the daemon answers `hello` with — the runtime compatibility check. */
export interface DaemonInfo {
  /** Wire-format version range the daemon speaks. */
  readonly protocolVersion: number
  readonly minProtocolVersion: number
  /** The daemon's BUILD version. Both spellings carry the same value; the
   *  wire field is `roveVersion`. */
  readonly roveVersion: string
  /** Channels THIS daemon broadcasts; `DAEMON_CHANNELS` is only what your SDK
   *  was built against. */
  readonly capabilities: readonly string[]
  /** The verb contract version `invoke` speaks; absent on a daemon without `api.invoke`. */
  readonly apiVersion?: number
  readonly daemonPid?: number
  /** The daemon's state root; a mod whose own home differs is talking to a
   *  foreign daemon. */
  readonly homeDir?: string
}

export class RoveSocket {
  private connection: Connection | null = null
  private nextId = 1
  private eventHandler: ((name: string, payload: unknown) => void) | null = null
  private closeHandler: ((err: Error) => void) | null = null

  /** Connect; resolves once the socket is up (before any `hello`). */
  connect(opts: RoveSocketOptions = {}): Promise<void> {
    const path = opts.socketPath ?? process.env.ROVE_SOCKET_PATH
    if (!path) return Promise.reject(new Error("ROVE_SOCKET_PATH is not set and no socketPath was given"))
    this.close()
    return new Promise((resolve, reject) => {
      const socket = createConnection(path, resolve)
      const connection: Connection = { socket, buffer: "", pending: new Map(), rejectConnect: reject }
      this.connection = connection
      socket.setEncoding("utf8")
      socket.on("data", (chunk: string) => this.onData(connection, chunk))
      socket.on("error", (err) => this.disconnect(connection, err, true))
      socket.on("close", () => this.disconnect(connection, new Error("daemon socket closed"), true))
    })
  }

  /** One request → its response payload (rejects on daemon error frames). */
  request<T = unknown>(name: string, payload?: unknown): Promise<T> {
    const connection = this.connection
    if (!connection) return Promise.reject(new Error("not connected — call connect() first"))
    const id = String(this.nextId++)
    const frame: DaemonFrame = { type: "request", id, name, payload }
    return new Promise<T>((resolve, reject) => {
      const data = `${JSON.stringify(frame)}\n`
      connection.pending.set(id, { resolve: resolve as (p: unknown) => void, reject })
      connection.socket.write(data)
    })
  }

  /**
   * Subscribe to broadcast channels (omit for all) and receive `event`
   * frames via `handler`. Role is always "pane": an SDK consumer must
   * never hold the daemon's GUI lifetime open.
   */
  async subscribe(handler: (name: string, payload: unknown) => void, channels?: readonly string[]): Promise<void> {
    this.eventHandler = handler
    await this.request("subscribe", { role: "pane", ...(channels ? { channels } : {}) })
  }

  /**
   * Run one `rove api` verb inside the daemon — the same contract as the CLI,
   * minus the process spawn. Resolves the envelope; a refusal is
   * `{ ok: false, error }`, not a rejection. Paths in params must be absolute
   * (the daemon has no cwd of yours), and stdin is unavailable.
   */
  invoke<T = unknown>(verb: string, params: ApiParams = {}): Promise<ApiEnvelope<T>> {
    return this.request<ApiEnvelope<T>>("api.invoke", { verb, params })
  }

  /**
   * Build version and broadcast channel list of the running daemon — the only
   * runtime compatibility check. An unknown channel name is silently dropped
   * from a `subscribe` filter.
   */
  async hello(): Promise<DaemonInfo> {
    const raw = await this.request<Record<string, unknown>>("hello", { tasks: false })
    const version = typeof raw.roveVersion === "string" ? raw.roveVersion : ""
    return {
      protocolVersion: Number(raw.protocolVersion ?? 0),
      minProtocolVersion: Number(raw.minProtocolVersion ?? 0),
      roveVersion: version,
      capabilities: Array.isArray(raw.capabilities) ? (raw.capabilities as string[]) : [],
      ...(typeof raw.apiVersion === "number" ? { apiVersion: raw.apiVersion } : {}),
      ...(typeof raw.daemonPid === "number" ? { daemonPid: raw.daemonPid } : {}),
      ...(typeof raw.homeDir === "string" ? { homeDir: raw.homeDir } : {}),
    }
  }

  /**
   * Called once when the connection dies (restart, crash, socket error).
   * `daemon.stopping` covers only a graceful stop, and a hosted pane's PTY
   * outlives the daemon, so without this a pane looks live while blind.
   * Reconnect here (`new RoveSocket()` + connect + subscribe) or tell the
   * user. Not called for your own `close()`.
   */
  onClose(handler: (err: Error) => void): void {
    this.closeHandler = handler
  }

  close(): void {
    const connection = this.connection
    if (connection) this.disconnect(connection, new Error("daemon socket closed"), false)
  }

  private onData(connection: Connection, chunk: string): void {
    connection.buffer += chunk
    let idx = connection.buffer.indexOf("\n")
    while (this.connection === connection && idx >= 0) {
      const line = connection.buffer.slice(0, idx)
      connection.buffer = connection.buffer.slice(idx + 1)
      idx = connection.buffer.indexOf("\n")
      if (!line.trim()) continue
      let frame: unknown
      try {
        frame = JSON.parse(line)
      } catch {
        continue // torn/foreign line — skip, never crash the mod
      }
      if (typeof frame !== "object" || frame === null || !("type" in frame)) continue
      if (frame.type === "response" && "id" in frame && typeof frame.id === "string") {
        const waiter = connection.pending.get(frame.id)
        if (!waiter) continue
        if ("error" in frame && frame.error) {
          const error = frame.error
          if (typeof error !== "object" || !("message" in error) || typeof error.message !== "string") continue
          connection.pending.delete(frame.id)
          waiter.reject(new Error(error.message))
        } else {
          connection.pending.delete(frame.id)
          waiter.resolve("payload" in frame ? frame.payload : undefined)
        }
      } else if (frame.type === "event" && "name" in frame && typeof frame.name === "string") {
        this.eventHandler?.(frame.name, "payload" in frame ? frame.payload : undefined)
      }
    }
  }

  private disconnect(connection: Connection, err: Error, notify: boolean): void {
    if (this.connection !== connection) return
    this.connection = null
    connection.rejectConnect(err)
    for (const waiter of connection.pending.values()) waiter.reject(err)
    connection.pending.clear()
    connection.socket.destroy()
    if (notify) this.closeHandler?.(err)
  }
}
