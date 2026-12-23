import { mkdtempSync, rmSync } from "node:fs"
import { type Socket, connect } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Orchestrator } from "@sma1lboy/rove-core/orchestrator/core.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import {
  type DaemonServer,
  type DaemonServerOptions,
  startDaemonServer,
} from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
import { daemonRuntime } from "../../src/core/daemon-runtime.ts"

export function fakeOrchestrator(overrides: Record<string, unknown> = {}): Orchestrator {
  return {
    subscribeTasks: (listener: (snapshot: unknown[]) => void) => {
      listener([])
      return () => {}
    },
    listTasks: () => [],
    getTask: () => undefined,
    canCheckpoint: () => false,
    settleProjectRows: async () => {},
    ...overrides,
  } as unknown as Orchestrator
}

export async function waitFor(cond: () => boolean, timeoutMs = 2000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (cond()) return true
    await new Promise((r) => setTimeout(r, 10))
  }
  return cond()
}

export interface RawWireFrame {
  readonly type?: string
  readonly id?: string
  readonly name?: string
  readonly payload?: unknown
  readonly error?: { readonly message: string; readonly name?: string }
}

export interface RawDaemonSocket {
  readonly socket: Socket
  readonly frames: readonly RawWireFrame[]
  sendLine(line: string): void
  request(name: string, payload?: unknown, id?: string): void
  nextFrame(match: (frame: RawWireFrame) => boolean, timeoutMs?: number): Promise<RawWireFrame>
  destroy(): void
}

export interface DaemonHarnessOptions {
  home?: string
  orchestrator?: Orchestrator
  server?: Partial<DaemonServerOptions>
  env?: Record<string, string>
  seedHome?: (dir: string) => void | Promise<void>
}

export interface DaemonHarness {
  readonly dir: string
  readonly socketPath: string
  readonly pidPath: string
  readonly server: DaemonServer
  client(): RoveDaemonClient
  rawSocket(): Promise<RawDaemonSocket>
  close(): Promise<void>
}

export async function bootDaemonHarness(opts: DaemonHarnessOptions = {}): Promise<DaemonHarness> {
  const dir = opts.home ?? mkdtempSync(join(tmpdir(), "rove-daemon-harness-"))
  const socketPath = join(dir, "daemon.sock")
  const pidPath = join(dir, "daemon.pid")

  const savedEnv = new Map<string, string | undefined>()
  const setEnv = (key: string, value: string): void => {
    if (!savedEnv.has(key)) savedEnv.set(key, process.env[key])
    process.env[key] = value
  }
  setEnv("ROVE_HOME_DIR", dir)
  for (const [key, value] of Object.entries(opts.env ?? {})) setEnv(key, value)
  await opts.seedHome?.(dir)

  const server = await startDaemonServer(() => opts.orchestrator ?? fakeOrchestrator(), {
    runtime: daemonRuntime,
    socketPath,
    pidPath,
    homeDir: dir,
    updatePollMs: 0,
    autoTitlePollMs: 0,
    prStatusPollMs: 0,
    uiPrefsDebounceMs: 0,
    keybindingsDebounceMs: 0,
    worktreeChangesTickMs: 0,
    transcriptActivityTickMs: 0,
    lowDiskTickMs: 0,
    ...opts.server,
  })

  const clients: RoveDaemonClient[] = []
  const rawSockets: RawDaemonSocket[] = []
  const trackClient = (client: RoveDaemonClient): RoveDaemonClient => {
    clients.push(client)
    return client
  }

  let closed = false
  return {
    dir,
    socketPath,
    pidPath,
    server,
    client() {
      return trackClient(new RoveDaemonClient(socketPath))
    },
    rawSocket() {
      return new Promise<RawDaemonSocket>((resolve, reject) => {
        const socket = connect(socketPath)
        const frames: RawWireFrame[] = []
        let buffer = ""
        socket.on("data", (chunk) => {
          buffer += chunk.toString("utf8")
          let nl = buffer.indexOf("\n")
          while (nl !== -1) {
            const line = buffer.slice(0, nl)
            buffer = buffer.slice(nl + 1)
            if (line.trim().length > 0) {
              try {
                frames.push(JSON.parse(line) as RawWireFrame)
              } catch {}
            }
            nl = buffer.indexOf("\n")
          }
        })
        socket.on("error", () => {})
        const raw: RawDaemonSocket = {
          socket,
          frames,
          sendLine(line) {
            socket.write(`${line}\n`)
          },
          request(name, payload, id = "1") {
            raw.sendLine(JSON.stringify({ type: "request", id, name, payload }))
          },
          async nextFrame(match, timeoutMs = 2000) {
            await waitFor(() => frames.some(match), timeoutMs)
            const frame = frames.find(match)
            if (!frame) throw new Error(`no matching frame within ${timeoutMs}ms (saw ${frames.length} frames)`)
            return frame
          },
          destroy() {
            socket.destroy()
          },
        }
        socket.once("connect", () => {
          rawSockets.push(raw)
          resolve(raw)
        })
        socket.once("error", reject)
      })
    },
    async close() {
      if (closed) return
      closed = true
      for (const raw of rawSockets) raw.destroy()
      for (const client of clients) client.close()
      await server.close().catch(() => {})
      for (const [key, value] of savedEnv) {
        if (value === undefined) Reflect.deleteProperty(process.env, key)
        else process.env[key] = value
      }
      if (!opts.home) rmSync(dir, { recursive: true, force: true })
    },
  }
}
