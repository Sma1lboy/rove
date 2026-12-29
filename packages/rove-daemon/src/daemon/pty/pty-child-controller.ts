import { clearTransientStatuses, createOscSignals, scanOscSignals } from "./osc-signals"

import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import path from "node:path"
import { filterAutomationEnv } from "../automations/automation-env.ts"
import type { PtySessionExit } from "../contracts/protocol.ts"
import { ImageBytes, RING_IMAGE_CAP } from "../infra/image-bytes.ts"
import { resolveDaemonHomeDir } from "../infra/paths.ts"
import { resolveSessionShell } from "../infra/platform-shell.js"
import { foldDefaultColorQueries, formatDefaultColorReply } from "../tasks/terminal-colors.ts"
import { scanTerminalModes } from "../tasks/terminal-modes.ts"
import { type PtyChild, type PtyDriver, type PtyExit, bunTerminalDriver } from "./pty-driver.ts"
import { embeddedTerminalEnv } from "./pty-env.js"
import { LAUNCH_PREFIX_FILE, type PtySessionState, type PtySpawnSpec, freshSessionState } from "./pty-host-types.ts"
import { scanOscTitle } from "./pty-observability.ts"
import { dropShellSessionFile, shellSession } from "./pty-shell-session.ts"
import { terminatePtyChild } from "./pty-termination.ts"

export interface PtyChildControllerDeps {
  readonly onProgramStatus?: (event: import("../activity/program-status-event").ProgramStatusEvent) => void
  readonly driver?: PtyDriver
  readonly scrollbackCap: number
  readonly onSessionStart?: (spare: boolean) => void
  readonly onOutput?: (session: PtySessionState, data: Buffer) => void
  readonly onExit?: (session: PtySessionState, exit: PtySessionExit) => void
  readonly log?: (event: string, message: string) => void
}

export const OUTPUT_COALESCE_MS = 16
const OUTPUT_BATCH_MAX_BYTES = 64 * 1024

export class PtyChildController {
  private readonly pending = new Map<PtySessionState, { bufs: Buffer[]; bytes: number }>()
  private readonly lastFlushAt = new WeakMap<PtySessionState, number>()
  private flushTimer: ReturnType<typeof setTimeout> | null = null

  constructor(private readonly deps: PtyChildControllerDeps) {}

  flushOutput(): void {
    if (this.flushTimer) clearTimeout(this.flushTimer)
    this.flushTimer = null
    for (const session of [...this.pending.keys()]) this.flushSession(session)
  }

  spawn(key: string, spec: PtySpawnSpec, spare = false): PtySessionState {
    const argv = spec.command && spec.command.length > 0 ? [...spec.command] : [spec.shell ?? resolveSessionShell()]
    const session = freshSessionState(key, spec, argv)
    this.startChild(session)
    if (session.alive) {
      this.deps.log?.("pty", `spawned ${argv[0]} for ${key} (pid ${session.proc?.pid})`)
      this.deps.onSessionStart?.(spare)
    }
    return session
  }

  startChild(session: PtySessionState): void {
    session.generation = randomUUID()
    session.oscSignals = undefined
    session.programStatusEvent = undefined
    this.reportStatus(session, null)
    try {
      const launch = launchWrapper(session.cwd, session.generation)
      const shell = launch.prefix.length === 0 ? shellSession(session.command, session.generation) : null
      session.launchFile = shell?.file
      const baseEnv = embeddedTerminalEnv(process.env, {
        TERM: "xterm-256color",
        COLUMNS: String(session.cols),
        LINES: String(session.rows),
        BASH_SILENCE_DEPRECATION_WARNING: "1",
        ROVE_TERMINAL_PTY: "1",
        ROVE_TERMINAL_PTY_HOME: resolveDaemonHomeDir(),
        ...(process.env.SHELL?.trim() ? {} : { SHELL: resolveSessionShell() }),
      })
      session.proc = (this.deps.driver ?? bunTerminalDriver())({
        argv: shell?.argv ?? [...launch.prefix, ...session.command],
        cwd: session.cwd,
        env: session.envPolicy ? filterAutomationEnv(baseEnv, session.envPolicy) : baseEnv,
        cols: session.cols,
        rows: session.rows,
        onData: (data) => this.onData(session, data),
      })
      session.alive = true
      if (shell) session.proc.write(shell.input)
      const reap = launch.reap
      void session.proc.exited
        .then(
          (exit) => this.markExited(session, exit),
          () => this.markExited(session),
        )
        .then(() => {
          if (reap.length > 0) spawn(reap[0] as string, reap.slice(1), { detached: true, stdio: "ignore" }).unref()
        })
    } catch (err) {
      session.alive = false
      dropShellSessionFile(session.launchFile)
      this.deps.log?.("pty", `spawn failed for ${session.key}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  adopt(session: PtySessionState, open: (onData: (data: Uint8Array) => void) => PtyChild): void {
    const proc = open((data) => this.onData(session, data))
    session.proc = proc
    session.alive = true
    void proc.exited.then(
      (exit) => this.markExited(session, exit),
      () => this.markExited(session),
    )
  }

  async endChild(session: PtySessionState): Promise<void> {
    if (!session.alive) return
    const proc = session.proc
    if (!proc) {
      this.markExited(session)
      return
    }
    await terminatePtyChild(
      proc,
      () => this.markExited(session),
      (line) => this.deps.log?.("pty-signal", `${session.key}: ${line}`),
      session.closeReason === "rove-update",
    )
  }

  markExited(session: PtySessionState, exit?: PtyExit): void {
    this.flushSession(session)
    if (!session.alive) return
    session.alive = false
    if (session.oscSignals) {
      const before = session.oscSignals.records.get("")
      clearTransientStatuses(session.oscSignals)
      if (before !== session.oscSignals.records.get("")) this.reportStatus(session, null)
    }
    const sessionExit: PtySessionExit = {
      code: exit?.code ?? null,
      signal: exit?.signal ?? null,
      at: new Date().toISOString(),
    }
    session.exit = sessionExit
    dropShellSessionFile(session.launchFile)
    try {
      session.proc?.close()
    } catch {}
    this.deps.onExit?.(session, sessionExit)
  }

  private reportStatus(
    session: PtySessionState,
    status: import("./osc-signals").ProgramStatus | null,
    reset?: true,
  ): void {
    if (session.evicted) return
    const at = Date.now()
    const event = {
      key: session.key,
      generation: session.generation,
      revision: Math.max((session.programStatusEvent?.revision ?? 0) + 1, at),
      at,
      status,
      ...(reset ? { reset } : {}),
    }
    session.programStatusEvent = event
    this.deps.onProgramStatus?.(event)
  }

  private onData(session: PtySessionState, data: string | Uint8Array): void {
    const buf = typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data)
    const queued = this.pending.get(session)
    if (queued) {
      queued.bufs.push(buf)
      queued.bytes += buf.byteLength
      if (queued.bytes >= OUTPUT_BATCH_MAX_BYTES) this.flushSession(session)
      return
    }
    const now = Date.now()
    if (now - (this.lastFlushAt.get(session) ?? 0) >= OUTPUT_COALESCE_MS) {
      this.lastFlushAt.set(session, now)
      this.process(session, buf)
      return
    }
    this.pending.set(session, { bufs: [buf], bytes: buf.byteLength })
    this.flushTimer ??= setTimeout(() => this.flushOutput(), OUTPUT_COALESCE_MS)
  }

  private flushSession(session: PtySessionState): void {
    const queued = this.pending.get(session)
    if (!queued) return
    this.pending.delete(session)
    this.lastFlushAt.set(session, Date.now())
    this.process(session, queued.bufs.length === 1 ? (queued.bufs[0] as Buffer) : Buffer.concat(queued.bufs))
  }

  private process(session: PtySessionState, buf: Buffer): void {
    const text = buf.toString("latin1")
    session.oscSignals ??= createOscSignals()
    const queries = scanOscSignals(session.oscSignals, buf, Date.now(), (status, reset) =>
      this.reportStatus(session, status, reset),
    )
    const colorQueries = foldDefaultColorQueries(session.colorQueryCarry, text)
    session.colorQueryCarry = colorQueries.carry
    const replies = colorQueries.slots.map((slot) => formatDefaultColorReply(slot, session.defaultColors))
    for (let i = 0; i < Math.min(queries, 16); i++) replies.push("\x1b]7501;?\x1b\\")
    const modeReplies = scanTerminalModes(session.modes, text)
    if (session.emulatorSinks.size === 0) replies.push(...modeReplies)
    if (replies.length > 0) {
      try {
        session.proc?.write(replies.join(""))
      } catch {}
    }
    scanOscTitle(session, buf)
    session.kitty.push(buf)
    session.imageBytes ??= new ImageBytes()
    const pictured = session.imageBytes.count(buf)
    if (pictured > 0) chunkImageBytes.set(buf, pictured)
    session.ringImageBytes = (session.ringImageBytes ?? 0) + pictured
    session.chunks.push(buf)
    session.bytes += buf.byteLength
    session.totalBytes += buf.byteLength
    session.lastActiveAt = Date.now()
    while (
      (session.bytes - session.ringImageBytes > this.deps.scrollbackCap || session.ringImageBytes > RING_IMAGE_CAP) &&
      session.chunks.length > 1
    ) {
      const dropped = session.chunks.shift()
      if (!dropped) break
      session.bytes -= dropped.byteLength
      session.ringImageBytes -= chunkImageBytes.get(dropped) ?? 0
      scanTerminalModes(session.ringModes, dropped.toString("latin1"))
    }
    this.deps.onOutput?.(session, buf)
  }
}

const chunkImageBytes = new WeakMap<Buffer, number>()

function launchWrapper(cwd: string, id: string): { prefix: readonly string[]; reap: readonly string[] } {
  let raw: string
  try {
    raw = readFileSync(path.join(cwd, LAUNCH_PREFIX_FILE), "utf8")
  } catch {
    return { prefix: [], reap: [] }
  }
  const file = JSON.parse(raw) as { prefix?: unknown; reap?: unknown }
  const argv = (field: unknown, name: string): string[] => {
    if (field === undefined && name === "reap") return []
    if (!Array.isArray(field) || !field.every((a) => typeof a === "string")) {
      throw new Error(`${LAUNCH_PREFIX_FILE} in ${cwd}: "${name}" is not a string array`)
    }
    return field.map((a) => a.replaceAll("{launch}", id))
  }
  return { prefix: argv(file.prefix, "prefix"), reap: argv(file.reap, "reap") }
}
