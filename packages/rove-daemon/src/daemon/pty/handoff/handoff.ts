import { type ChildProcess, spawn, spawnSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { closeSync, fstatSync, openSync, readFileSync, statSync, writeSync } from "node:fs"
import type { Readable, Writable } from "node:stream"
import { StringDecoder } from "node:string_decoder"
import { isatty } from "node:tty"
import type { ProgramStatusEvent } from "../../activity/program-status-event.ts"
import { type AutomationEnvPolicy, parseAutomationEnvPolicy } from "../../automations/automation-env.ts"
import { HANDOFF_FAILED, HANDOFF_UNSUPPORTED } from "../../contracts/protocol.ts"
import { DEFAULT_TERMINAL_COLORS, parseTerminalDefaultColors } from "../../tasks/terminal-colors.ts"
import { freshModeTrack, normalizeTerminalModes } from "../../tasks/terminal-modes.ts"
import { KittyTransmits } from "../kitty-transmits.ts"
import type { PtyChild, PtyExit, PtyHandoffSource } from "../pty-driver.ts"
import type { PtySessionState } from "../pty-host-types.ts"
import { handedStatus } from "./handed-status.ts"

export const HANDOFF_FDS_ENV = "ROVE_PTY_HANDOFF_FDS"
const CONTROL_FD = 3
const FIRST_MASTER_FD = 4
const PREPARE_TIMEOUT_MS = 20_000
const SNAPSHOT_TIMEOUT_MS = 20_000
const READY_TIMEOUT_MS = 20_000
const EXIT_POLL_MS = 1000
const EXIT_DRAIN_MS = 200
const WRITE_RETRY_MS = 10
const READ_RETRY_MS = 100
const NOTHING_LEFT: HandoffRest = { typed: {}, closed: [] }

export interface HandoffSession {
  readonly key: string
  readonly generation: string
  readonly pid: number
  readonly slavePath: string
  readonly cwd: string
  readonly command: readonly string[]
  readonly envPolicy?: AutomationEnvPolicy
  readonly launchFile?: string
  readonly cols: number
  readonly rows: number
  readonly title: string
  readonly totalBytes: number
  readonly lastActiveAt?: number
  readonly ringB64: string
  readonly ringModes: unknown
  readonly modes: unknown
  readonly defaultColors: unknown
  readonly interruptedAt?: number
  readonly programStatusEvent?: ProgramStatusEvent
}

export interface HandoffCandidate {
  readonly session: PtySessionState
  readonly fd: number
  readonly slavePath: string
  readonly source: PtyHandoffSource
}

export interface HandoffRest {
  readonly typed: Readonly<Record<string, readonly string[]>>
  readonly closed: readonly string[]
}

type ControlMessage =
  | { readonly t: "prepared"; readonly pid: number }
  | { readonly t: "snapshot"; readonly sessions: readonly HandoffSession[] }
  | { readonly t: "ready"; readonly pid: number; readonly takesRest?: true }
  | ({ readonly t: "rest" } & HandoffRest)
  | { readonly t: "error"; readonly message: string }

export function handoffError(name: string, message: string, extra: Record<string, unknown> = {}): Error {
  return Object.assign(new Error(`${name}: ${message}`), { name, ...extra })
}

function slavePathOfMaster(fds: readonly number[]): string | null {
  if (process.platform !== "linux") return null
  for (const fd of fds) {
    try {
      const index = /^tty-index:\s*(\d+)$/m.exec(readFileSync(`/proc/self/fdinfo/${fd}`, "utf8"))?.[1]
      if (index) return `/dev/pts/${index}`
    } catch {}
  }
  return null
}

function assertDistinctTerminals(count: number): void {
  const seen = new Set<string>()
  for (let fd = FIRST_MASTER_FD; fd < FIRST_MASTER_FD + count; fd++) {
    if (!isatty(fd)) throw new Error(`inherited fd ${fd} is not a terminal`)
    const id = process.platform === "linux" ? slavePathOfMaster([fd]) : String(fstatSync(fd).rdev)
    if (id === null) continue
    if (seen.has(id)) throw new Error("the running host cannot pass every session on; no session was moved")
    seen.add(id)
  }
}

function slavePathOf(pid: number): string | null {
  const tty = spawnSync("ps", ["-o", "tty=", "-p", String(pid)], { encoding: "utf8" }).stdout?.trim()
  return tty && !tty.startsWith("?") ? `/dev/${tty}` : null
}

export function handoffCandidate(session: PtySessionState): HandoffCandidate | string {
  const source = session.proc?.handoff
  const pid = session.proc?.pid
  if (!source || !pid) return `${session.key}: its PTY driver cannot expose a raw master fd`
  const slavePath = source.slavePath ?? slavePathOfMaster(source.fds) ?? slavePathOf(pid)
  if (!slavePath) return `${session.key}: pid ${pid} has no controlling terminal`
  let slaveRdev: number
  try {
    slaveRdev = statSync(slavePath).rdev
  } catch {
    return `${session.key}: cannot stat ${slavePath}`
  }
  for (const fd of source.fds) {
    try {
      if (fstatSync(fd).rdev !== slaveRdev) return { session, fd, slavePath, source }
    } catch {}
  }
  return `${session.key}: no master fd found for ${slavePath}`
}

export function toHandoffSession(candidate: HandoffCandidate): HandoffSession {
  const { session } = candidate
  return {
    key: session.key,
    generation: session.generation,
    pid: session.proc?.pid ?? 0,
    slavePath: candidate.slavePath,
    cwd: session.cwd,
    command: [...session.command],
    ...(session.envPolicy ? { envPolicy: session.envPolicy } : {}),
    ...(session.launchFile ? { launchFile: session.launchFile } : {}),
    cols: session.cols,
    rows: session.rows,
    title: session.title,
    totalBytes: session.totalBytes,
    lastActiveAt: session.lastActiveAt,
    ringB64: Buffer.concat(session.chunks).toString("base64"),
    ringModes: session.ringModes.modes,
    modes: session.modes.modes,
    defaultColors: session.defaultColors,
    ...(session.interruptedAt ? { interruptedAt: session.interruptedAt } : {}),
    ...(session.programStatusEvent ? { programStatusEvent: session.programStatusEvent } : {}),
  }
}

export function fromHandoffSession(record: HandoffSession): PtySessionState {
  const ring = Buffer.from(record.ringB64, "base64")
  const kitty = new KittyTransmits()
  kitty.push(ring)
  const envPolicy = parseAutomationEnvPolicy(record.envPolicy)
  return {
    key: record.key,
    generation: record.generation || randomUUID(),
    cwd: record.cwd,
    proc: null,
    alive: false,
    chunks: ring.byteLength > 0 ? [ring] : [],
    bytes: ring.byteLength,
    totalBytes: Math.max(record.totalBytes, ring.byteLength),
    lastActiveAt: record.lastActiveAt ?? Date.now(),
    cols: record.cols,
    rows: record.rows,
    command: record.command,
    ...(envPolicy ? { envPolicy } : {}),
    ...(record.launchFile ? { launchFile: record.launchFile } : {}),
    title: record.title,
    titleCarry: "",
    titleDecoder: new StringDecoder("utf8"),
    colorQueryCarry: "",
    defaultColors: parseTerminalDefaultColors(record.defaultColors) ?? DEFAULT_TERMINAL_COLORS,
    modes: freshModeTrack(normalizeTerminalModes(record.modes)),
    ringModes: freshModeTrack(normalizeTerminalModes(record.ringModes)),
    kitty,
    sinks: new Map(),
    emulatorSinks: new Set(),
    parked: false,
    parkedScreenBytes: 0,
    exit: null,
    restored: false,
    lastFreezeAtMs: 0,
    frozenTotalBytes: record.totalBytes,
    ...(typeof record.interruptedAt === "number" ? { interruptedAt: record.interruptedAt } : {}),
    ...handedStatus(record, ring),
  }
}

export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return (err as NodeJS.ErrnoException).code !== "ESRCH"
  }
}

export function terminalWriter(fd: number): { write(data: string): void; settled(): Promise<void> } {
  let pending: Buffer[] = []
  const settle: (() => void)[] = []
  const flush = (): void => {
    while (pending.length > 0) {
      const head = pending[0] as Buffer
      let n: number
      try {
        n = writeSync(fd, head)
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "EAGAIN") {
          pending = []
          for (const done of settle.splice(0)) done()
          throw err
        }
        setTimeout(() => {
          try {
            flush()
          } catch {}
        }, WRITE_RETRY_MS)
        return
      }
      if (n < head.byteLength) pending[0] = head.subarray(n)
      else pending.shift()
    }
    for (const done of settle.splice(0)) done()
  }
  return {
    write(data) {
      const idle = pending.length === 0
      pending.push(Buffer.from(data, "utf8"))
      if (idle) flush()
    },
    settled: () => (pending.length === 0 ? Promise.resolve() : new Promise((resolve) => settle.push(resolve))),
  }
}

export function adoptPtyChild(opts: {
  readonly fd: number
  readonly pid: number
  readonly slavePath: string
  readonly onData: (data: Uint8Array) => void
  readonly start?: Promise<readonly string[]>
}): PtyChild {
  const { fd, pid, slavePath } = opts
  let settle!: (exit: PtyExit) => void
  const exited = new Promise<PtyExit>((resolve) => {
    settle = resolve
  })
  let stopped = false
  const input = terminalWriter(fd)
  let waiting: string[] | undefined = opts.start ? [] : undefined
  let resizing: Promise<unknown> = Promise.resolve()
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  let poll: ReturnType<typeof setInterval> | undefined
  const stop = (): void => {
    if (stopped) return
    stopped = true
    clearInterval(poll)
    void Promise.resolve(reader?.cancel())
      .catch(() => {})
      .finally(() => {
        try {
          closeSync(fd)
        } catch {}
      })
  }
  const finish = (): void => {
    settle({ code: null, signal: null })
  }
  void (async () => {
    const typed = (await opts.start) ?? []
    if (stopped) return
    const held = [...typed, ...(waiting ?? [])]
    waiting = undefined
    try {
      for (const data of held) input.write(data)
    } catch {}
    poll = setInterval(() => {
      if (pidAlive(pid)) return
      clearInterval(poll)
      setTimeout(finish, EXIT_DRAIN_MS)
    }, EXIT_POLL_MS)
    poll.unref?.()
    for (;;) {
      try {
        reader = Bun.file(fd).stream().getReader()
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          if (value) opts.onData(value)
        }
      } catch {}
      if (stopped) return
      if (!pidAlive(pid)) return finish()
      await new Promise((resolve) => setTimeout(resolve, READ_RETRY_MS))
      if (stopped) return
    }
  })()
  return {
    pid,
    exited,
    write(data) {
      if (stopped) throw new Error("pty released")
      if (waiting) waiting.push(data)
      else input.write(data)
    },
    resize(cols, rows) {
      resizing = resizing.then(
        () =>
          new Promise<void>((resolve) => {
            const proc = spawn("sh", ["-c", 'stty rows "$1" cols "$2" < "$0"', slavePath, String(rows), String(cols)], {
              stdio: "ignore",
            })
            proc.once("exit", () => resolve())
            proc.once("error", () => resolve())
          }),
      )
    },
    close: stop,
    kill(signal) {
      process.kill(pid, signal)
    },
    handoff: { fds: [fd], slavePath, release: stop },
  }
}

async function* controlMessages(source: AsyncIterable<Uint8Array | string>): AsyncGenerator<ControlMessage> {
  const decoder = new StringDecoder("utf8")
  let buf = ""
  for await (const chunk of source) {
    buf += typeof chunk === "string" ? chunk : decoder.write(Buffer.from(chunk))
    for (let nl = buf.indexOf("\n"); nl >= 0; nl = buf.indexOf("\n")) {
      const line = buf.slice(0, nl)
      buf = buf.slice(nl + 1)
      if (line.trim()) yield JSON.parse(line) as ControlMessage
    }
  }
}

function nextMessage(
  messages: AsyncIterator<ControlMessage>,
  timeoutMs: number,
  what: string,
  gone?: Promise<string>,
): Promise<ControlMessage> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const race: Promise<ControlMessage>[] = [
    messages.next().then((r) => {
      if (r.done) throw new Error(`control channel closed while waiting for ${what}`)
      if (r.value.t === "error") throw new Error(`successor reported: ${r.value.message}`)
      return r.value
    }),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`no ${what} within ${timeoutMs}ms`)), timeoutMs)
    }),
  ]
  if (gone) race.push(gone.then((why) => Promise.reject(new Error(`successor ${why} before ${what}`))))
  return Promise.race(race).finally(() => clearTimeout(timer))
}

export interface HeldSessions {
  readonly sessions: readonly HandoffSession[]
  handedOver(takesRest: boolean): Promise<HandoffRest>
  takeBack(): void
}

export interface HandOffOptions {
  readonly command: readonly string[]
  readonly candidates: readonly HandoffCandidate[]
  readonly commit: () => HeldSessions
  readonly env?: NodeJS.ProcessEnv
  readonly log?: (event: string, message: string) => void
  readonly prepareTimeoutMs?: number
  readonly readyTimeoutMs?: number
}

const neverCollected = new Set<ChildProcess>()

export async function handOffToSuccessor(opts: HandOffOptions): Promise<{ pid: number; sessions: number }> {
  if (process.platform === "win32") throw handoffError(HANDOFF_UNSUPPORTED, "live handoff needs POSIX PTYs")
  const [file, ...args] = opts.command
  if (!file) throw handoffError(HANDOFF_FAILED, "no successor command")
  const fds = opts.candidates.map((c) => c.fd)
  if (fds.some((fd, i) => fd < FIRST_MASTER_FD + i))
    throw handoffError(HANDOFF_UNSUPPORTED, "a session's terminal cannot be passed on in this order")
  const child = spawn(file, args, {
    stdio: ["ignore", "inherit", "inherit", "pipe", ...fds],
    detached: true,
    env: { ...(opts.env ?? process.env), [HANDOFF_FDS_ENV]: String(fds.length) },
  })
  neverCollected.add(child)
  const control = child.stdio[3] as (Readable & Writable) | null
  control?.on("error", () => {})
  const gone = new Promise<string>((resolve) => {
    child.once("exit", (code, signal) => resolve(`exited (${signal ?? `code ${code}`})`))
    child.once("error", (err) => resolve(`failed to start (${err.message})`))
  })
  let held: HeldSessions | undefined
  try {
    if (!control) throw new Error("successor has no control channel")
    const messages = controlMessages(control)
    const prepared = await nextMessage(messages, opts.prepareTimeoutMs ?? PREPARE_TIMEOUT_MS, "prepared", gone)
    if (prepared.t !== "prepared") throw new Error(`expected prepared, got ${prepared.t}`)
    held = opts.commit()
    const { sessions } = held
    control.write(`${JSON.stringify({ t: "snapshot", sessions } satisfies ControlMessage)}\n`)
    const ready = await nextMessage(messages, opts.readyTimeoutMs ?? READY_TIMEOUT_MS, "ready", gone)
    if (ready.t !== "ready") throw new Error(`expected ready, got ${ready.t}`)
    const rest = await held.handedOver(ready.takesRest === true)
    await new Promise<void>((resolve) => {
      void gone.then(() => resolve())
      control.end(`${JSON.stringify({ t: "rest", ...rest } satisfies ControlMessage)}\n`, () => resolve())
    })
    opts.log?.("handoff", `pid ${ready.pid} took over ${sessions.length} live session(s)`)
    return { pid: ready.pid, sessions: sessions.length }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    try {
      if (child.pid) process.kill(-child.pid, "SIGKILL")
    } catch {}
    await gone
    held?.takeBack()
    opts.log?.("handoff", `aborted, still serving: ${message}`)
    throw handoffError(HANDOFF_FAILED, message, { tookBack: held !== undefined })
  } finally {
    control?.destroy()
    child.unref()
  }
}

export interface IncomingHandoff {
  receive(): Promise<Array<{ readonly record: HandoffSession; readonly fd: number }>>
  readonly released: Promise<HandoffRest>
  ready(): void
  fail(err: unknown): void
}

export function takeIncomingHandoff(env: NodeJS.ProcessEnv = process.env): IncomingHandoff | null {
  const raw = env[HANDOFF_FDS_ENV]
  if (raw === undefined) return null
  Reflect.deleteProperty(env, HANDOFF_FDS_ENV)
  const count = Number(raw)
  const send = (msg: ControlMessage): void => {
    writeSync(CONTROL_FD, `${JSON.stringify(msg)}\n`)
  }
  const messages = controlMessages(Bun.file(CONTROL_FD).stream() as unknown as AsyncIterable<Uint8Array>)
  let released!: (rest: HandoffRest) => void
  const done = (): void => {
    void messages.return(undefined).finally(() => {
      try {
        closeSync(CONTROL_FD)
      } catch {}
      openSync("/dev/null", "r")
    })
  }
  return {
    released: new Promise<HandoffRest>((resolve) => {
      released = resolve
    }),
    async receive() {
      if (!Number.isInteger(count) || count < 0) throw new Error(`bad ${HANDOFF_FDS_ENV}=${raw}`)
      assertDistinctTerminals(count)
      send({ t: "prepared", pid: process.pid })
      const msg = await nextMessage(messages, SNAPSHOT_TIMEOUT_MS, "snapshot")
      if (msg.t !== "snapshot") throw new Error(`expected snapshot, got ${msg.t}`)
      if (msg.sessions.length !== count)
        throw new Error(`snapshot has ${msg.sessions.length} sessions for ${count} fds`)
      return msg.sessions.map((record, i) => ({ record, fd: FIRST_MASTER_FD + i }))
    },
    ready() {
      try {
        send({ t: "ready", pid: process.pid, takesRest: true })
      } catch {}
      void messages
        .next()
        .then(
          ({ value }) => (value?.t === "rest" ? value : NOTHING_LEFT),
          () => NOTHING_LEFT,
        )
        .then((rest) => {
          released(rest)
          done()
        })
    },
    fail(err) {
      try {
        send({ t: "error", message: err instanceof Error ? err.message : String(err) })
      } catch {}
      done()
    },
  }
}
