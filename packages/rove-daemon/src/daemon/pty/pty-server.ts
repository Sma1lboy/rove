import { readFileSync } from "node:fs"
import { mkdir } from "node:fs/promises"
import { type Server, createServer } from "node:net"
import { dirname } from "node:path"
import { type DaemonFrame, HANDOFF_IN_PROGRESS, HANDOFF_UNSUPPORTED, frameToLine } from "../contracts/protocol.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { writeTextAtomic } from "../infra/json-file.ts"
import { ensureOwnerOnlyStateDir } from "../infra/owner-only.ts"
import {
  defaultPtyFreezeDir,
  defaultPtyHostPidPath,
  defaultPtyHostSocketPath,
  endpointPathFor,
  isWindowsPipePath,
  resolveDaemonHomeDir,
} from "../infra/paths.ts"
import { restoreGatePolicy } from "../quota/engine-lifecycle-config.ts"
import { ClientWriter } from "../runtime/client-writer.ts"
import { LineReceiver } from "../runtime/line-receiver.ts"
import { type SocketOwnershipGuard, createSocketOwnershipGuard, listenOnUnixSocket } from "../runtime/socket-guard.ts"
import { type HandoffCandidate, handOffToSuccessor, handoffError, takeIncomingHandoff } from "./handoff/handoff.ts"
import { migrateLegacyPtyHostData } from "./pty-data-migration.ts"
import type { PtyDriver } from "./pty-driver.ts"
import { forgetPtyExit, recordPtyExit } from "./pty-exit-store.ts"
import { FREEZE_RESTORE_MAX_BYTES, FREEZE_TTL_MS, fileFreezeSink, loadFrozenSessions } from "./pty-freeze-store.ts"
import { PtyHost } from "./pty-host.ts"
import { RestoreGate } from "./pty-restore-gate.ts"
import { type PtyClientState, type PtyVerbDeps, dispatchPtyRequest } from "./pty-server-verbs.ts"

const DEFAULT_IDLE_EXIT_MS = 60_000
const DEFAULT_ORPHAN_CHECK_MS = 30_000
const HANDOFF_CANDIDATE_ATTEMPTS = 5
const HANDOFF_CANDIDATE_RETRY_MS = 100
const LISTEN_RETRY_MS = 1000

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
  readonly prepareSpawn?: () => Promise<void> | undefined
  readonly freezeDir?: string
  readonly onStop?: () => void
  readonly log?: (event: string, message: string) => void
  readonly version?: string
  readonly handoffCommand?: () => readonly string[]
  readonly handoffTimeoutMs?: number
}

export interface PtyHostServer {
  readonly socketPath: string
  readonly pidPath: string
  close(): Promise<void>
}

function checkPtyHostOrphaned(pidPath: string, bootedAtMs: number, maxLifetimeMs: number | null): string | null {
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

function createPtyHostInstance(
  options: PtyHostServerOptions,
  freezeDir: string,
  clients: Set<PtyClientState>,
  log: (event: string, message: string) => void,
  hooks: { cancelIdle: () => void; onEmpty: () => void },
): PtyHost {
  const tellWatchers = (name: "pty.programStatus" | "pty.closed", payload: unknown): void => {
    for (const client of clients) if (client.watchProgramStatus) writeFrame(client, { type: "event", name, payload })
  }
  const ptys = new PtyHost({
    onProgramStatus: (event) => tellWatchers("pty.programStatus", event),
    onSessionClosed: (key) => tellWatchers("pty.closed", { key, at: Date.now() }),
    onSessionStart: hooks.cancelIdle,
    onSessionSpawned: (key) => {
      try {
        forgetPtyExit(key)
      } catch (err) {
        log("pty", `exit record clear failed for ${key}: ${err instanceof Error ? err.message : String(err)}`)
      }
    },
    onSessionEnd: () => {
      if (ptys.liveCount() === 0) hooks.onEmpty()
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
  return ptys
}

function handlePtyClientLine(client: PtyClientState, line: string, verbDeps: PtyVerbDeps): void {
  if (line.trim().length === 0) return
  let frame: DaemonFrame | null = null
  try {
    frame = JSON.parse(line) as DaemonFrame
  } catch {
    writeFrame(client, { type: "response", id: "parse-error", error: { message: "malformed frame" } })
  }
  if (!frame) return
  if (frame.type !== "request") {
    writeFrame(client, { type: "response", id: "parse-error", error: { message: "requests only" } })
    return
  }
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

function createPtySocketServer(
  clients: Set<PtyClientState>,
  ptys: PtyHost,
  log: (event: string, message: string) => void,
  onLine: (client: PtyClientState, line: string) => void,
): Server {
  return createServer((socket) => {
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
      if (!receiver.push(chunk, (line) => onLine(client, line))) {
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
}

async function settledHandoffCandidates(ptys: PtyHost): Promise<HandoffCandidate[]> {
  for (let attempt = 1; ; attempt++) {
    try {
      return ptys.handoffCandidates()
    } catch (err) {
      if (attempt === HANDOFF_CANDIDATE_ATTEMPTS) throw err
      await new Promise((resolve) => setTimeout(resolve, HANDOFF_CANDIDATE_RETRY_MS))
    }
  }
}

async function runPtyHandoff(
  ptys: PtyHost,
  command: () => readonly string[],
  pipeSocket: boolean,
  state: { handingOff: boolean; readonly unreachable: boolean },
  requestStop: () => void,
  listenAgain: () => Promise<void>,
  readyTimeoutMs: number | undefined,
  log: (event: string, message: string) => void,
): Promise<unknown> {
  if (state.handingOff) throw handoffError(HANDOFF_IN_PROGRESS, "a handoff is already running")
  if (pipeSocket) throw handoffError(HANDOFF_UNSUPPORTED, "live handoff needs POSIX PTYs")
  state.handingOff = true
  try {
    const candidates = await settledHandoffCandidates(ptys)
    await ptys.endWarmSpare()
    ptys.flushFrozen()
    const result = await handOffToSuccessor({
      command: command(),
      candidates,
      commit: () => ptys.holdForHandoff(candidates),
      readyTimeoutMs,
      log,
    })
    requestStop()
    return { handedOff: true, pid: result.pid, sessions: result.sessions }
  } catch (err) {
    if ((err as { tookBack?: boolean }).tookBack || state.unreachable) await listenAgain()
    state.handingOff = false
    throw err
  }
}

function createIdleExitController(
  idleExitMs: number,
  isStopping: () => boolean,
  liveCount: () => number,
  onIdleExit: () => void,
  log: (event: string, message: string) => void,
): { cancel: () => void; arm: () => void } {
  let idleTimer: ReturnType<typeof setTimeout> | null = null
  const cancel = (): void => {
    if (idleTimer) clearTimeout(idleTimer)
    idleTimer = null
  }
  const arm = (): void => {
    if (isStopping()) return
    cancel()
    idleTimer = setTimeout(() => {
      if (isStopping() || liveCount() > 0) return
      log("idle", `no live sessions for ${idleExitMs}ms — exiting`)
      onIdleExit()
    }, idleExitMs)
  }
  return { cancel, arm }
}

interface PtyListener {
  readonly server: Server
  readonly guard: SocketOwnershipGuard
}

async function bindPtyHostSocket(
  { server, guard }: PtyListener,
  socketPath: string,
  pidPath: string,
  replaceLive: boolean,
): Promise<void> {
  await listenOnUnixSocket(server, socketPath, { replaceLive })
  await guard.arm(server)
  await writeTextAtomic(pidPath, `${process.pid}\n`)
  if (!isWindowsPipePath(socketPath)) await writeTextAtomic(endpointPathFor(pidPath), `${socketPath}\n`)
}

function startPtyOrphanWatch(deps: {
  readonly pidPath: string
  readonly bootedAtMs: number
  readonly maxLifetimeMs: number | null
  readonly orphanCheckMs: number
  readonly shouldSkip: () => boolean
  readonly onOrphan: () => void
  readonly log: (event: string, message: string) => void
}): ReturnType<typeof setInterval> {
  const timer = setInterval(() => {
    if (deps.shouldSkip()) return
    const reason = checkPtyHostOrphaned(deps.pidPath, deps.bootedAtMs, deps.maxLifetimeMs)
    if (!reason) return
    deps.log("orphan", `${reason} — exiting rather than outliving my owner`)
    deps.onOrphan()
  }, deps.orphanCheckMs)
  timer.unref?.()
  return timer
}

async function preparePtyHostStateDirs(socketPath: string, pidPath: string, pipeSocket: boolean): Promise<void> {
  await ensureOwnerOnlyStateDir(resolveDaemonHomeDir())
  if (!pipeSocket) await mkdir(dirname(socketPath), { recursive: true })
  await mkdir(dirname(pidPath), { recursive: true })
}

async function adoptIncomingHandoffIfPresent(
  ptys: PtyHost,
  incoming: ReturnType<typeof takeIncomingHandoff>,
): Promise<void> {
  if (!incoming) return
  try {
    ptys.adoptHandedOff(await incoming.receive(), incoming.released)
  } catch (err) {
    incoming.fail(err)
    throw err
  }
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
  const state = { handingOff: false, unreachable: false }
  let stopping = false
  let closing: Promise<void> | null = null
  let orphanTimer: ReturnType<typeof setInterval> | null = null

  const idle = createIdleExitController(
    idleExitMs,
    () => stopping,
    () => ptys.liveCount(),
    () => void stop(),
    log,
  )
  const ptys = createPtyHostInstance(options, freezeDir, clients, log, { cancelIdle: idle.cancel, onEmpty: idle.arm })
  await adoptIncomingHandoffIfPresent(ptys, incoming)

  const pipeSocket = isWindowsPipePath(socketPath)
  await preparePtyHostStateDirs(socketPath, pidPath, pipeSocket)

  const requestStop = (): void => {
    setTimeout(() => void stop(), 0).unref()
  }
  const handoffCommand = options.handoffCommand
  const verbDeps: PtyVerbDeps = {
    ptys,
    writeFrame,
    restoreGate: new RestoreGate(restoreGatePolicy()),
    requestStop,
    handingOff: () => state.handingOff,
    ...(handoffCommand
      ? {
          handoff: () =>
            runPtyHandoff(
              ptys,
              handoffCommand,
              pipeSocket,
              state,
              requestStop,
              listenAgain,
              options.handoffTimeoutMs,
              log,
            ),
        }
      : {}),
    ...(options.prepareSpawn ? { prepareSpawn: options.prepareSpawn } : {}),
    ...(options.version ? { version: options.version } : {}),
  }
  const newListener = (): PtyListener => {
    const server = createPtySocketServer(clients, ptys, log, (client, line) =>
      handlePtyClientLine(client, line, verbDeps),
    )
    const guard = createSocketOwnershipGuard({
      socketPath,
      pidPath,
      ...(options.socketWatchMs !== undefined ? { watchMs: options.socketWatchMs } : {}),
      onLost: () => {
        if (state.handingOff || listener.guard !== guard) return
        log("sock", "socket path was taken over or removed — exiting")
        void stop()
      },
    })
    return { server, guard }
  }
  let listener = newListener()
  const listenAgain = async (): Promise<void> => {
    const previous = listener
    const next = newListener()
    listener = next
    try {
      await bindPtyHostSocket(next, socketPath, pidPath, true)
      state.unreachable = false
      await previous.guard.release(previous.server)
    } catch (err) {
      listener = previous
      state.unreachable = true
      log("sock", `cannot listen again: ${err instanceof Error ? err.message : String(err)}`)
      void next.guard.release(next.server).catch(() => {})
      setTimeout(() => {
        if (!stopping && !state.handingOff) void listenAgain()
      }, LISTEN_RETRY_MS).unref()
    }
  }

  const api: PtyHostServer = {
    socketPath,
    pidPath,
    close() {
      closing ??= (async () => {
        stopping = true
        idle.cancel()
        if (orphanTimer) clearInterval(orphanTimer)
        await ptys.shutdown()
        for (const client of Array.from(clients)) client.socket.destroy()
        await listener.guard.release(listener.server)
      })()
      return closing
    },
  }
  async function stop(): Promise<void> {
    await api.close().catch((err) => logDaemonError("pty-host-shutdown", err))
    options.onStop?.()
  }

  try {
    await bindPtyHostSocket(listener, socketPath, pidPath, incoming !== null)
    incoming?.ready()
  } catch (err) {
    if (incoming) incoming.fail(err)
    else await api.close()
    throw err
  }
  if (!stopping) {
    orphanTimer = startPtyOrphanWatch({
      pidPath,
      bootedAtMs,
      maxLifetimeMs,
      orphanCheckMs,
      shouldSkip: () => stopping || state.handingOff || state.unreachable,
      onOrphan: () => void stop(),
      log,
    })
  }
  idle.arm()
  log("boot", `pty host listening on ${socketPath}`)
  return api
}

function writeFrame(client: Pick<PtyClientState, "writer">, frame: DaemonFrame): void {
  client.writer.write(frameToLine(frame))
}
