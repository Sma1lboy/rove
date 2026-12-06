import { readFileSync } from "node:fs"
import { mkdir } from "node:fs/promises"
import { type Server, createServer } from "node:net"
import { dirname } from "node:path"
import { ClientWriter } from "./client-writer.ts"
import { logDaemonError } from "./crash-log.ts"
import { restoreGatePolicy } from "./engine-lifecycle-config.ts"
import { writeTextAtomic } from "./json-file.ts"
import { LineReceiver } from "./line-receiver.ts"
import { ensureOwnerOnlyStateDir } from "./owner-only.ts"
import {
  defaultPtyFreezeDir,
  defaultPtyHostPidPath,
  defaultPtyHostSocketPath,
  endpointPathFor,
  isWindowsPipePath,
  resolveDaemonHomeDir,
} from "./paths.ts"
import { type DaemonFrame, HANDOFF_IN_PROGRESS, HANDOFF_UNSUPPORTED, frameToLine } from "./protocol.ts"
import { migrateLegacyPtyHostData } from "./pty-data-migration.ts"
import type { PtyDriver } from "./pty-driver.ts"
import { forgetPtyExit, recordPtyExit } from "./pty-exit-store.ts"
import { FREEZE_RESTORE_MAX_BYTES, FREEZE_TTL_MS, fileFreezeSink, loadFrozenSessions } from "./pty-freeze-store.ts"
import { handOffToSuccessor, handoffError, takeIncomingHandoff } from "./pty-handoff.ts"
import { PtyHost } from "./pty-host.ts"
import { RestoreGate } from "./pty-restore-gate.ts"
import { type PtyClientState, type PtyVerbDeps, dispatchPtyRequest } from "./pty-server-verbs.ts"
import { createSocketOwnershipGuard, listenOnUnixSocket } from "./socket-guard.ts"

const DEFAULT_IDLE_EXIT_MS = 60_000

const DEFAULT_ORPHAN_CHECK_MS = 30_000

function resolveMaxLifetimeMs(): number | null {
  const raw = process.env.ROVE_PTY_MAX_LIFETIME_MS
  if (raw === undefined) return null
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? n : null
}

function resolveIdleExitMs(): number {
  const raw = process.env.ROVE_PTY_IDLE_EXIT_MS
  if (raw === undefined) return DEFAULT_IDLE_EXIT_MS
  const n = Number(raw)
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_IDLE_EXIT_MS
}

export interface PtyHostServerOptions {
  readonly socketPath?: string
  readonly pidPath?: string
  readonly idleExitMs?: number
  readonly orphanCheckMs?: number
  readonly socketWatchMs?: number
  readonly maxLifetimeMs?: number | null
  readonly driver?: PtyDriver
  readonly freezeDir?: string
  readonly onStop?: () => void
  readonly log?: (event: string, message: string) => void
  readonly version?: string
  readonly handoffCommand?: () => readonly string[]
}

export interface PtyHostServer {
  readonly socketPath: string
  readonly pidPath: string
  close(): Promise<void>
}

export async function startPtyHostServer(options: PtyHostServerOptions = {}): Promise<PtyHostServer> {
  migrateLegacyPtyHostData()
  const socketPath = options.socketPath ?? defaultPtyHostSocketPath()
  const pidPath = options.pidPath ?? defaultPtyHostPidPath()
  const freezeDir = options.freezeDir ?? defaultPtyFreezeDir()
  const idleExitMs = options.idleExitMs || resolveIdleExitMs()
  const orphanCheckMs = options.orphanCheckMs || DEFAULT_ORPHAN_CHECK_MS
  const maxLifetimeMs = options.maxLifetimeMs ?? resolveMaxLifetimeMs()
  const bootedAtMs = Date.now()
  const log = options.log ?? (() => {})
  const clients = new Set<PtyClientState>()
  const incoming = takeIncomingHandoff()
  let handingOff = false
  let stopping = false
  let closing: Promise<void> | null = null
  let idleTimer: ReturnType<typeof setTimeout> | null = null

  const cancelIdle = (): void => {
    if (idleTimer) clearTimeout(idleTimer)
    idleTimer = null
  }
  const armIdle = (): void => {
    if (stopping) return
    cancelIdle()
    idleTimer = setTimeout(() => {
      if (stopping || ptys.liveCount() > 0) return
      log("idle", `no live sessions for ${idleExitMs}ms — exiting`)
      void stop()
    }, idleExitMs)
  }

  const orphaned = (): string | null => {
    if (maxLifetimeMs !== null && Date.now() - bootedAtMs >= maxLifetimeMs) {
      return `exceeded its ${maxLifetimeMs}ms lifetime ceiling`
    }
    let owner: string
    try {
      owner = readFileSync(pidPath, "utf8").trim()
    } catch {
      return `pidfile ${pidPath} is gone`
    }
    const pid = Number.parseInt(owner, 10)
    if (pid === process.pid) return null
    return Number.isInteger(pid) ? `pidfile ${pidPath} now names pid ${pid}` : `pidfile ${pidPath} is unreadable`
  }

  let orphanTimer: ReturnType<typeof setInterval> | null = null

  const ptys = new PtyHost({
    onProgramStatus: (event) => {
      for (const client of clients) {
        if (client.watchProgramStatus) writeFrame(client, { type: "event", name: "pty.programStatus", payload: event })
      }
    },
    onSessionStart: cancelIdle,
    onSessionSpawned: (key) => {
      try {
        forgetPtyExit(key)
      } catch (err) {
        log("pty", `exit record clear failed for ${key}: ${err instanceof Error ? err.message : String(err)}`)
      }
    },
    onSessionEnd: () => {
      if (ptys.liveCount() === 0) armIdle()
    },
    onSessionExit: (info) => {
      try {
        recordPtyExit(info)
      } catch (err) {
        log("pty", `exit record write failed for ${info.key}: ${err instanceof Error ? err.message : String(err)}`)
      }
    },
    freeze: fileFreezeSink(freezeDir),
    driver: options.driver,
    log,
  })
  ptys.restoreFrozen(
    loadFrozenSessions(freezeDir, Date.now(), (s) => {
      const mib = (bytes: number): string => `${Math.round(bytes / (1024 * 1024))}MB`
      const notes = [`restored ${s.restored} (${mib(s.bytesRead)})`]
      if (s.deferred > 0) notes.push(`${s.deferred} left unread past the ${mib(FREEZE_RESTORE_MAX_BYTES)} budget`)
      if (s.expired > 0) notes.push(`${s.expired} deleted past the ${FREEZE_TTL_MS / 86_400_000}-day TTL`)
      if (s.unreadable > 0) notes.push(`${s.unreadable} unreadable`)
      log("freeze", notes.join(", "))
    }),
  )
  if (incoming) {
    try {
      ptys.adoptHandedOff(await incoming.receive())
    } catch (err) {
      incoming.fail(err)
      throw err
    }
  }

  const pipeSocket = isWindowsPipePath(socketPath)
  await ensureOwnerOnlyStateDir(resolveDaemonHomeDir())
  if (!pipeSocket) await mkdir(dirname(socketPath), { recursive: true })
  await mkdir(dirname(pidPath), { recursive: true })

  const server: Server = createServer((socket) => {
    const client: PtyClientState = {
      socket,
      writer: new ClientWriter(socket, {
        onOverflow: () => {
          log("backpressure", "disconnecting PTY client whose critical queue exceeded 8MiB")
          socket.destroy()
        },
      }),
    }
    clients.add(client)
    const receiver = new LineReceiver()
    socket.on("data", (chunk: Buffer) => {
      if (!receiver.push(chunk, (line) => handleLine(client, line))) {
        log("framing", "disconnecting PTY client whose request exceeded 8MiB")
        socket.destroy()
      }
    })
    socket.on("error", () => {})
    socket.on("close", () => {
      clients.delete(client)
      ptys.detachClient(client)
    })
  })

  const sockGuard = createSocketOwnershipGuard({
    socketPath,
    pidPath,
    ...(options.socketWatchMs !== undefined ? { watchMs: options.socketWatchMs } : {}),
    onLost: () => {
      if (handingOff) return
      log("sock", "socket path was taken over or removed — exiting")
      void stop()
    },
  })

  const api: PtyHostServer = {
    socketPath,
    pidPath,
    close() {
      closing ??= (async () => {
        stopping = true
        cancelIdle()
        if (orphanTimer) clearInterval(orphanTimer)
        await ptys.shutdown()
        for (const client of Array.from(clients)) client.socket.destroy()
        await sockGuard.release(server)
      })()
      return closing
    },
  }

  async function stop(): Promise<void> {
    await api.close().catch((err) => logDaemonError("pty-host-shutdown", err))
    options.onStop?.()
  }

  const requestStop = (): void => {
    setTimeout(() => void stop(), 0).unref()
  }

  const handoffCommand = options.handoffCommand
  const handoff = async (command: () => readonly string[]): Promise<unknown> => {
    if (handingOff) throw handoffError(HANDOFF_IN_PROGRESS, "a handoff is already running")
    if (pipeSocket) throw handoffError(HANDOFF_UNSUPPORTED, "live handoff needs POSIX PTYs")
    const candidates = ptys.handoffCandidates()
    handingOff = true
    try {
      await ptys.endWarmSpare()
      ptys.flushFrozen()
      const result = await handOffToSuccessor({
        command: command(),
        candidates,
        commit: () => ptys.releaseForHandoff(candidates),
        log,
      })
      requestStop()
      return { handedOff: true, pid: result.pid, sessions: result.sessions }
    } catch (err) {
      if ((err as { committed?: boolean }).committed) requestStop()
      else handingOff = false
      throw err
    }
  }

  const verbDeps: PtyVerbDeps = {
    ptys,
    writeFrame,
    restoreGate: new RestoreGate(restoreGatePolicy()),
    requestStop,
    handingOff: () => handingOff,
    ...(handoffCommand ? { handoff: () => handoff(handoffCommand) } : {}),
    ...(options.version ? { version: options.version } : {}),
  }

  function handleLine(client: PtyClientState, line: string): void {
    if (line.trim().length > 0) {
      let frame: DaemonFrame | null = null
      try {
        frame = JSON.parse(line) as DaemonFrame
      } catch {
        writeFrame(client, { type: "response", id: "parse-error", error: { message: "malformed frame" } })
      }
      if (frame) {
        if (frame.type !== "request") {
          writeFrame(client, { type: "response", id: "parse-error", error: { message: "requests only" } })
        } else {
          const req = frame
          const reply = (payload: unknown): void =>
            writeFrame(client, { type: "response", id: req.id, name: req.name, payload })
          const fail = (err: unknown): void =>
            writeFrame(client, {
              type: "response",
              id: req.id,
              name: req.name,
              error: {
                message: err instanceof Error ? err.message : String(err),
                ...(err instanceof Error && err.name !== "Error" ? { name: err.name } : {}),
              },
            })
          try {
            const payload = dispatchPtyRequest(req, client, verbDeps)
            if (payload instanceof Promise) payload.then(reply, fail)
            else reply(payload)
          } catch (err) {
            fail(err)
          }
        }
      }
    }
  }

  try {
    await listenOnUnixSocket(server, socketPath, { replaceLive: incoming !== null })
    await sockGuard.arm(server)
    await writeTextAtomic(pidPath, `${process.pid}\n`)
    if (!pipeSocket) await writeTextAtomic(endpointPathFor(pidPath), `${socketPath}\n`)
    incoming?.ready()
  } catch (err) {
    incoming?.fail(err)
    await api.close()
    throw err
  }
  if (!stopping) {
    orphanTimer = setInterval(() => {
      if (stopping || handingOff) return
      const reason = orphaned()
      if (!reason) return
      log("orphan", `${reason} — exiting rather than outliving my owner`)
      void stop()
    }, orphanCheckMs)
    orphanTimer.unref?.()
  }
  armIdle()
  log("boot", `pty host listening on ${socketPath}`)
  return api
}

function writeFrame(client: Pick<PtyClientState, "writer">, frame: DaemonFrame): void {
  client.writer.write(frameToLine(frame))
}
