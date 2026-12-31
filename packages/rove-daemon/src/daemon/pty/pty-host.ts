import { type DaemonFrame, HANDOFF_UNSUPPORTED, PTY_WRITE_FAILED, type PtyPeekResult } from "../contracts/protocol.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import {
  type TerminalDefaultColors,
  formatColorSchemeReport,
  parseTerminalDefaultColors,
} from "../tasks/terminal-colors.ts"
import { replayStart, terminalModePreamble } from "../tasks/terminal-modes.ts"
import {
  type HandoffCandidate,
  type HandoffRest,
  type HandoffSession,
  type HeldSessions,
  adoptPtyChild,
  fromHandoffSession,
  handoffCandidate,
  handoffError,
} from "./handoff/handoff.ts"
import { holdSessions } from "./handoff/hold.ts"
import { PtyChildController } from "./pty-child-controller.ts"
import { shouldFreeze } from "./pty-freeze-policy.ts"
import { type FrozenPtySession, freezeSession, thawSession } from "./pty-freeze-store.ts"
import type { PtyAttachResult, PtyHostOptions, PtySessionState, PtySink, PtySpawnSpec } from "./pty-host-types.ts"
import {
  type PtyCloseReason,
  type PtyHostStats,
  type PtySessionInfo,
  describeExit,
  hostStats,
  peekRing,
  ringTail,
  sessionInfo,
} from "./pty-observability.ts"
import { WarmSpare } from "./pty-warm.ts"

export type { PtyHostStats, PtySessionInfo } from "./pty-observability.ts"
export { foldOscTitle } from "./pty-observability.ts"
export type { PtyAttachResult, PtyHostOptions, PtySessionState, PtySink, PtySpawnSpec } from "./pty-host-types.ts"

const LOGGED_WRITE_BYTES = 1024

export const DEFAULT_SCROLLBACK_CAP = 512 * 1024
const EXIT_TAIL_BYTES = 16 * 1024
const INTERRUPT_KEYS: ReadonlySet<string> = new Set(["\x1b", "\x03", "\x1b[27u", "\x1b[27;1u", "\x1b[99;5u"])

function fullReplay(session: PtySessionState, ring: Buffer): Buffer {
  return Buffer.concat([
    Buffer.from(terminalModePreamble(session.ringModes.modes), "latin1"),
    session.kitty.replay(),
    ring.subarray(replayStart(session.ringModes, ring)),
  ])
}

export { FREEZE_INTERVAL_MS, FREEZE_MIN_APPENDED_BYTES, FREEZE_STALE_MS } from "./pty-freeze-policy.ts"

export class PtyHost {
  private readonly sessions = new Map<string, PtySessionState>()
  private readonly opts: PtyHostOptions
  private readonly scrollbackCap: number
  private shuttingDown = false
  private parkRestoreDeltas = 0
  private parkRestoreFallbacks = 0
  private readonly childController: PtyChildController
  private readonly warmSpare: WarmSpare
  private readonly evicting = new Map<string, Promise<void>>()

  constructor(opts: PtyHostOptions = {}) {
    this.opts = opts
    this.scrollbackCap = opts.scrollbackCap ?? DEFAULT_SCROLLBACK_CAP
    this.childController = new PtyChildController({
      driver: opts.driver,
      onProgramStatus: (event) => this.opts.onProgramStatus?.(event),
      scrollbackCap: this.scrollbackCap,
      onSessionStart: (spare) => {
        if (!spare) this.opts.onSessionStart?.()
      },
      onOutput: (session, data) => {
        if (session.sinks.size === 0) {
          this.maybeFreeze(session)
          return
        }
        const frame: DaemonFrame = {
          type: "event",
          name: "pty.data",
          payload: { key: session.key, data: data.toString("base64"), offset: session.totalBytes },
        }
        for (const sink of session.sinks.values()) sink(frame)
        this.maybeFreeze(session)
      },
      onExit: (session, exit) => {
        if (session.handedOff) return
        const frame: DaemonFrame = {
          type: "event",
          name: "pty.exit",
          payload: { key: session.key, pid: session.proc?.pid ?? null, ...exit },
        }
        for (const sink of session.sinks.values()) sink(frame)
        if (session.evicted) {
          session.exit = null
          session.restored = true
          this.opts.log?.("pty", `evicted idle session ${session.key}`)
          this.opts.onSessionEnd?.()
          return
        }
        this.opts.log?.("pty", `session ${session.key} exited${describeExit(exit)}`)
        this.maybeFreeze(session, true)
        if (!this.shuttingDown) {
          try {
            this.opts.onSessionExit?.({
              key: session.key,
              pid: session.proc?.pid ?? null,
              exit,
              ...(session.closeReason && { reason: session.closeReason }),
              tail: session.closedByRequest ? "" : ringTail(session.chunks, session.bytes, EXIT_TAIL_BYTES),
              cols: session.cols,
            })
          } catch {}
        }
        this.opts.onSessionEnd?.()
      },
      log: (event, message) => this.opts.log?.(event, message),
    })
    this.warmSpare = new WarmSpare({
      spawn: (key, spec, spare) => this.childController.spawn(key, spec, spare),
      endChild: (session) => this.childController.endChild(session),
      markExited: (session) => this.childController.markExited(session),
      log: (event, message) => this.opts.log?.(event, message),
      onSessionStart: () => this.opts.onSessionStart?.(),
    })
  }

  open(
    key: string,
    spec: PtySpawnSpec,
    token: object,
    sink: PtySink,
    sinceOffset?: number,
    sincePid?: number,
    answersQueries = false,
  ): PtyAttachResult {
    this.flushOutput()
    let session = this.sessions.get(key)
    let created = false
    let respawned = false
    if (session) session.lastActiveAt = Date.now()
    if (!session) {
      created = true
      session = this.warmSpare.adopt(key, spec) ?? this.childController.spawn(key, spec)
      this.sessions.set(key, session)
    } else if (!session.alive && session.restored) {
      this.respawn(session, spec)
      respawned = session.alive
    } else if (
      session.alive &&
      spec.cols !== undefined &&
      spec.rows !== undefined &&
      (session.cols !== spec.cols || session.rows !== spec.rows)
    ) {
      this.resize(key, spec.cols, spec.rows)
    }
    if (created || respawned) this.opts.onSessionSpawned?.(key)
    const defaultColors = parseTerminalDefaultColors(spec.defaultColors)
    if (defaultColors) this.setColors(key, defaultColors)
    session.sinks.set(token, sink)
    if (answersQueries) session.emulatorSinks.add(token)
    else session.emulatorSinks.delete(token)
    session.parked = false
    session.parkedScreenBytes = 0
    const windowStart = session.totalBytes - session.bytes
    let replay: Buffer = Buffer.concat(session.chunks)
    let sinceValid = false
    if (
      !created &&
      sinceOffset !== undefined &&
      sinceOffset >= windowStart &&
      sinceOffset <= session.totalBytes &&
      sincePid !== undefined &&
      sincePid === session.proc?.pid
    ) {
      replay = replay.subarray(sinceOffset - windowStart)
      sinceValid = true
    }
    if (sinceOffset !== undefined && sincePid !== undefined) {
      if (sinceValid) this.parkRestoreDeltas++
      else this.parkRestoreFallbacks++
    }
    if (!sinceValid) replay = fullReplay(session, replay)
    return {
      replay: replay.toString("base64"),
      alive: session.alive,
      pid: session.proc?.pid ?? null,
      created,
      respawned,
      offset: session.totalBytes,
      sinceValid,
      cols: session.cols,
      rows: session.rows,
    }
  }

  flushOutput(): void {
    this.childController.flushOutput()
  }

  warm(cwd: string, shell?: string, cols = 80, rows = 24): void {
    this.warmSpare.warm(cwd, shell, cols, rows)
  }

  write(key: string, data: string): boolean {
    const session = this.sessions.get(key)
    if (!session?.alive || session.evicted) return false
    if (data.length === 0) return true
    if (data.length >= LOGGED_WRITE_BYTES) {
      this.opts.log?.("pty", `wrote ${data.length} bytes to ${key}`)
    }
    session.lastActiveAt = Date.now()
    session.inputAt = Math.max(session.lastActiveAt, (session.inputAt ?? 0) + 1)
    if (INTERRUPT_KEYS.has(data)) session.interruptedAt = Date.now()
    try {
      session.proc?.write(data)
      return true
    } catch (error) {
      this.opts.log?.("pty", `write failed on ${key} (${data.length} bytes): ${String(error)}`)
      throw Object.assign(new Error(`pty write failed on ${key}`), { name: PTY_WRITE_FAILED })
    }
  }

  setColors(key: string, colors: TerminalDefaultColors): void {
    const session = this.sessions.get(key)
    if (!session) return
    const before = session.defaultColors
    session.defaultColors = colors
    if (before.foreground === colors.foreground && before.background === colors.background) return
    if (!session.alive || !session.modes.modes.colorSchemeReport) return
    try {
      session.proc?.write(formatColorSchemeReport(colors))
    } catch {}
  }

  resize(key: string, cols: number, rows: number): void {
    const session = this.sessions.get(key)
    if (!session?.alive) return
    const changed = session.cols !== cols || session.rows !== rows
    session.cols = cols
    session.rows = rows
    try {
      session.proc?.resize(cols, rows)
    } catch {}
    if (!changed) return
    const frame: DaemonFrame = { type: "event", name: "pty.size", payload: { key, cols, rows } }
    for (const sink of session.sinks.values()) sink(frame)
  }

  killIfGeneration(
    key: string,
    expectedGeneration: string,
  ): { accepted: true } | { accepted: false; reason: "missing-session" | "generation-mismatch" } {
    const session = this.sessions.get(key)
    if (!session) return { accepted: false, reason: "missing-session" }
    if (session.generation !== expectedGeneration) return { accepted: false, reason: "generation-mismatch" }
    void this.kill(key).catch((err) => logDaemonError("pty-kill", err))
    return { accepted: true }
  }

  kill(key: string, reason: PtyCloseReason = "owner-stop"): Promise<void> {
    const session = this.sessions.get(key)
    if (!session) return Promise.resolve()
    this.sessions.delete(key)
    session.closedByRequest = true
    session.closeReason = reason
    this.opts.onSessionClosed?.(key)
    this.opts.freeze?.drop(key)
    return this.childController.endChild(session)
  }

  evict(key: string, expectedGeneration: string, expectedOffset?: number) {
    this.flushOutput()
    const session = this.sessions.get(key)
    if (!session?.alive || session.evicted) return { evicted: false, reason: "not-live" }
    if (session.generation !== expectedGeneration) return { evicted: false, reason: "generation-mismatch" }
    if (session.sinks.size > 0) return { evicted: false, reason: "attached" }
    if (expectedOffset !== undefined && session.totalBytes !== expectedOffset)
      return { evicted: false, reason: "active" }
    if (!this.opts.freeze || key.startsWith("::")) return { evicted: false, reason: "no-freeze" }
    session.evicted = true
    this.maybeFreeze(session, true)
    const ended = this.childController
      .endChild(session)
      .catch((err) => logDaemonError("pty-evict", err))
      .finally(() => this.evicting.delete(key))
    this.evicting.set(key, ended)
    return { evicted: true }
  }

  evictionEnded(key: string): Promise<void> | undefined {
    return this.evicting.get(key)
  }

  rename(from: string, to: string): boolean {
    this.flushOutput()
    const session = this.sessions.get(from)
    if (!session || session.handedOff || from === to || this.sessions.has(to)) return false
    this.sessions.delete(from)
    session.key = to
    if (session.programStatusEvent) {
      const previous = session.programStatusEvent
      this.opts.onProgramStatus?.({ ...previous, revision: previous.revision + 1, at: Date.now(), status: null })
      session.programStatusEvent = { ...previous, key: to, revision: previous.revision + 1, at: Date.now() }
      this.opts.onProgramStatus?.(session.programStatusEvent)
    }
    this.sessions.set(to, session)
    this.opts.freeze?.drop(from)
    this.maybeFreeze(session, true)
    this.opts.log?.("pty", `renamed session ${from} → ${to}`)
    return true
  }

  detach(key: string, token: object, parked = false, parkedScreenBytes = 0): void {
    const session = this.sessions.get(key)
    if (!session) return
    if (session.sinks.delete(token)) session.lastActiveAt = Date.now()
    session.emulatorSinks.delete(token)
    this.applyParkedOnDetach(session, parked, parkedScreenBytes)
  }

  detachClient(token: object): void {
    for (const session of this.sessions.values()) {
      session.emulatorSinks.delete(token)
      if (!session.sinks.delete(token)) continue
      session.lastActiveAt = Date.now()
      this.applyParkedOnDetach(session)
    }
  }

  private applyParkedOnDetach(session: PtySessionState, parked = false, parkedScreenBytes = 0): void {
    if (session.sinks.size !== 0) return
    session.parked = parked
    session.parkedScreenBytes = parked ? Math.max(0, parkedScreenBytes) : 0
  }

  get(key: string): PtySessionInfo | undefined {
    const session = this.sessions.get(key)
    return session ? sessionInfo(session) : undefined
  }

  list(): PtySessionInfo[] {
    this.flushOutput()
    return Array.from(this.sessions.values(), (s) => sessionInfo(s))
  }

  peek(key: string, sinceOffset?: number, preamble = false): PtyPeekResult {
    this.flushOutput()
    const session = this.sessions.get(key)
    const peek = {
      ...peekRing(session, sinceOffset),
      cols: session?.cols,
      rows: session?.rows,
      launchedAt: session?.launchedAt,
      inputAt: session?.inputAt ?? 0,
    }
    if (!preamble || !session || sinceOffset !== undefined) return peek
    return { ...peek, data: fullReplay(session, Buffer.from(peek.data, "base64")).toString("base64") }
  }

  stats(): PtyHostStats {
    this.flushOutput()
    return this.statsWithoutFlush()
  }

  statsWithoutFlush(): PtyHostStats {
    return hostStats(this.sessions.values(), this.scrollbackCap, this.parkRestoreDeltas, this.parkRestoreFallbacks)
  }

  async killAll(): Promise<void> {
    const sessions = Array.from(this.sessions.keys(), (key) => this.kill(key))
    sessions.push(this.warmSpare.end())
    await Promise.all(sessions)
  }

  async shutdown(): Promise<void> {
    this.flushFrozen()
    this.shuttingDown = true
    const endings = Array.from(this.sessions.values(), (session) => this.childController.endChild(session))
    endings.push(this.warmSpare.end())
    await Promise.all(endings)
  }

  flushFrozen(): void {
    this.flushOutput()
    for (const session of this.sessions.values()) this.maybeFreeze(session, true)
  }

  restoreFrozen(records: readonly FrozenPtySession[]): number {
    let restoredCount = 0
    for (const record of records) {
      if (this.sessions.has(record.key)) continue
      const session = thawSession(record, this.scrollbackCap)
      if (!session) continue
      this.sessions.set(record.key, session)
      restoredCount++
    }
    if (restoredCount > 0) this.opts.log?.("pty", `restored ${restoredCount} frozen session(s) from disk`)
    return restoredCount
  }

  handedOver = false

  handoffCandidates(): HandoffCandidate[] {
    this.flushOutput()
    const candidates: HandoffCandidate[] = []
    for (const session of this.sessions.values()) {
      if (!session.alive || session.evicted) continue
      const candidate = handoffCandidate(session)
      if (typeof candidate === "string") throw handoffError(HANDOFF_UNSUPPORTED, candidate)
      candidates.push(candidate)
    }
    return candidates.sort((a, b) => a.fd - b.fd)
  }

  endWarmSpare(): Promise<void> {
    return this.warmSpare.end()
  }

  holdForHandoff(candidates: readonly HandoffCandidate[], copy?: (fd: number) => number): HeldSessions {
    this.flushOutput()
    return holdSessions(candidates, {
      resume: (session, terminal) =>
        this.childController.adopt(session, (onData) => adoptPtyChild({ ...terminal, onData })),
      forget: (session) => {
        this.handedOver = true
        if (this.sessions.get(session.key) === session) this.sessions.delete(session.key)
      },
      isOpen: (session) => this.sessions.get(session.key) === session,
      ...(copy ? { copy } : {}),
    })
  }

  adoptHandedOff(
    entries: readonly { readonly record: HandoffSession; readonly fd: number }[],
    rest?: Promise<HandoffRest>,
  ): void {
    for (const { record, fd } of entries) {
      const session = fromHandoffSession(record)
      this.childController.adopt(session, (onData) =>
        adoptPtyChild({
          fd,
          pid: record.pid,
          slavePath: record.slavePath,
          onData,
          ...(rest ? { start: rest.then(({ typed }) => typed[record.key] ?? []) } : {}),
        }),
      )
      this.sessions.set(record.key, session)
      this.opts.onSessionStart?.()
    }
    void rest?.then(({ closed }) => {
      for (const key of closed) void this.kill(key).catch((err) => logDaemonError("pty-kill", err))
    })
    if (entries.length > 0) this.opts.log?.("pty", `adopted ${entries.length} live session(s) from the previous host`)
  }

  private respawn(session: PtySessionState, spec: PtySpawnSpec): void {
    const wasEvicted = session.evicted === true
    session.restored = false
    session.evicted = false
    session.exit = null
    session.launchedAt = session.totalBytes
    if (spec.command && spec.command.length > 0) session.command = [...spec.command]
    if (spec.envPolicy !== undefined) session.envPolicy = spec.envPolicy
    session.cols = spec.cols ?? session.cols
    session.rows = spec.rows ?? session.rows
    session.defaultColors = parseTerminalDefaultColors(spec.defaultColors) ?? session.defaultColors
    this.childController.startChild(session)
    if (!session.alive) return
    if (wasEvicted) this.maybeFreeze(session, true)
    this.opts.log?.("pty", `respawned restored session ${session.key} (pid ${session.proc?.pid})`)
    this.opts.onSessionStart?.()
  }

  private maybeFreeze(session: PtySessionState, force = false): void {
    const freeze = this.opts.freeze
    if (!freeze || session.key.startsWith("::")) return
    if (session.closedByRequest || session.handedOff || this.shuttingDown) return
    const now = Date.now()
    if (!force && !shouldFreeze(session, now)) return
    session.lastFreezeAtMs = now
    session.frozenTotalBytes = session.totalBytes
    const record = freezeSession(session)
    if (!force && freeze.saveAsync) freeze.saveAsync(record)
    else freeze.save(record)
  }

  liveCount(): number {
    let n = 0
    for (const session of this.sessions.values()) if (session.alive) n++
    return n
  }
}
