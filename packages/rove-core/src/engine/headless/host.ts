import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { dirname, join } from "node:path"
import { setRoveEnv } from "@sma1lboy/rove-daemon/compat-env"
import { startFileWatchTrigger } from "@sma1lboy/rove-daemon/daemon/file-watch-trigger"
import { BOT_CHECKIN, BOT_QUIET, BOT_RULES_CHANGED } from "../../bots/store.ts"
import { cardTextStream } from "../../cards/cards.ts"
import { withoutSentFrom } from "../../connectors/bot-entry.ts"
import { createDaemonReporter } from "../daemon-reporter.ts"
import type { EngineActivityDetail, EngineActivityKind } from "../hook-events.ts"
import { engineEntry } from "../registry.ts"
import { followUps } from "./follow-ups.ts"
import { headlessModePath, isBotHome, keepMode, restoreKeptMode } from "./kept-mode.ts"
import {
  ASK_REPLIED,
  HEADLESS_MODES,
  type HeadlessAsk,
  type HeadlessControl,
  type HeadlessHost,
  type HeadlessLive,
  type HeadlessMode,
  type HeadlessSession,
  LOCKED_MODE_MESSAGE,
  deferredGate,
  headlessControlPath,
  headlessLivePath,
  outputTail,
  replyKey,
} from "./live.ts"
import { typedInput } from "./typed-input.ts"

const FLUSH_MS = 50
const CONTROL_MS = 50
const idleTool = { tool: null, toolId: undefined, output: "" }
const idleTurn = { working: false, compacting: false, text: "", ask: null, ...idleTool }

export const askPick = (ask: HeadlessLive["ask"], words: string) =>
  ask && /^\d+$/.test(words) ? ask.options[Number(words) - 1] : undefined

function watchControl(path: string, control: (line: string) => void): () => void {
  let read = 0
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, "")
  const drain = (): void => {
    let size = 0
    try {
      size = statSync(path).size
    } catch {
      return
    }
    if (size < read) read = 0
    if (size === read) return
    const fd = openSync(path, "r")
    const bytes = Buffer.alloc(size - read)
    readSync(fd, bytes, 0, bytes.length, read)
    closeSync(fd)
    const text = bytes.toString("utf8")
    const whole = text.lastIndexOf("\n") + 1
    read += Buffer.byteLength(text.slice(0, whole))
    for (const line of text.slice(0, whole).split("\n")) if (line) control(line)
  }
  return startFileWatchTrigger({ filePath: path, debounceMs: CONTROL_MS, onTrigger: drain, onError: () => {} })
}

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export async function runHeadlessSubcommand(argv: readonly string[]): Promise<void> {
  const [engine = "", ...rest] = argv
  const entry = engineEntry(engine)
  if (!entry.headless) {
    process.stderr.write(`${engine || "this engine"} cannot run headless\n`)
    process.exit(2)
  }
  const modes = entry.headless.modes
  setRoveEnv("HEADLESS", "1")
  const name = entry.displayName
  const cwd = process.cwd()
  const taskId = process.env.ROVE_TASK_ID?.trim()
  const tabId = process.env.ROVE_TAB_ID?.trim()
  const livePath = taskId && tabId ? headlessLivePath(taskId, tabId) : null
  const controlPath = taskId && tabId ? headlessControlPath(taskId, tabId) : null
  const modePath = taskId && tabId && isBotHome(cwd) ? headlessModePath(taskId, tabId) : null

  const out = (text: string): void => void process.stdout.write(text.replace(/\r?\n/g, "\r\n"))
  let atLineStart = true
  const say = (text: string): void => {
    if (!text) return
    out(text)
    atLineStart = text.endsWith("\n")
  }
  const fresh = (): void => {
    if (!atLineStart) say("\n")
  }
  const note = (text: string): void => say(`\x1b[2m${text}\x1b[0m\n`)
  const prose = cardTextStream(say)

  const reporter = createDaemonReporter(cwd, engine)
  let sessionId = ""
  const report = (kind: EngineActivityKind, detail?: EngineActivityDetail): void =>
    void reporter.report(kind, sessionId, "", detail)
  const title = (working: boolean): void => void process.stdout.write(`\x1b]0;${working ? "⠂" : "✳"} ${name}\x07`)

  let state: Omit<HeadlessLive, "pid"> = {
    engine,
    followUps: true,
    defersCards: true,
    ...idleTurn,
    mode: null,
    modes,
    settled: "",
    model: null,
  }
  let timer: ReturnType<typeof setTimeout> | null = null
  const write = (): void => {
    timer = null
    if (!livePath) return
    try {
      mkdirSync(dirname(livePath), { recursive: true })
      writeFileSync(`${livePath}.tmp`, JSON.stringify({ pid: process.pid, ...state } satisfies HeadlessLive))
      renameSync(`${livePath}.tmp`, livePath)
    } catch {}
  }
  const set = (patch: Partial<Omit<HeadlessLive, "pid">>): void => {
    state = { ...state, ...patch }
    timer ??= setTimeout(write, FLUSH_MS)
  }

  let interrupted = false
  let checkin = false
  let compactingIdle = false
  const turnStart = (): void => {
    if (compactingIdle) {
      compactingIdle = false
      return
    }
    if (state.working || checkin) return
    set({ working: true, error: null })
    title(true)
    report("turn-start")
  }
  const setCompacting = (active: boolean): void => {
    if (active) {
      if (state.compacting) return
      fresh()
      note("[compacting]")
      if (!checkin) {
        if (!state.working) {
          compactingIdle = true
          set({ working: true, compacting: true, ...idleTool, error: null })
          title(true)
          report("turn-start")
        } else {
          set({ compacting: true, ...idleTool })
        }
      }
      report("pre-compact")
      return
    }
    if (!state.compacting) return
    const wasIdle = compactingIdle
    compactingIdle = false
    if (wasIdle) {
      set({ working: false, compacting: false })
      title(false)
      report("session-start")
      pending.drain()
    } else {
      set({ compacting: false })
    }
  }
  const compacted = (): void => {
    setCompacting(false)
    fresh()
    note("[compacted]")
    report("post-compact")
  }
  let answer: ((key: string) => void) | null = null
  const keep = (card: HeadlessAsk): void =>
    void reporter.raiseGate(deferredGate(card)).then((kept) => {
      if (!kept) note(`could not keep "${card.title}" open for later`)
    })
  const defer = (own = false): void => {
    const card = state.ask
    if (!card) return
    const key = replyKey(card, own)
    answer?.(key)
    if (key === ASK_REPLIED) keep(card)
  }
  const reply = (text: string, own = false) => {
    fresh()
    say(`> ${text}\n`)
    defer(own)
    submit(text.trim())
  }
  const busy = () => state.working || checkin
  const pending = followUps(busy, reply, () => {
    if (!interrupted) interrupt(false)
  })
  const host: HeadlessHost = {
    cwd,
    say,
    note,
    stream: (delta) => {
      if (!delta) return
      if (state.text === "") fresh()
      prose.push(delta)
      turnStart()
      if (!checkin) set({ text: state.text + delta })
    },
    settle: (text) => {
      if (text.trim() === BOT_QUIET) {
        if (checkin) return
        prose.end()
        set({ settled: "", text: "" })
        return
      }
      if (checkin) {
        checkin = false
        turnStart()
      }
      prose.end()
      set({ settled: text, text: "" })
    },
    tool: (label, toolId) => {
      if (label) {
        prose.end()
        fresh()
        note(`[tool] ${label}`)
        turnStart()
      }
      if (!checkin) set({ tool: label, toolId, output: "" })
    },
    output: (text) => {
      if (!checkin && state.tool) set({ output: outputTail(text) })
    },
    compacting: setCompacting,
    compacted,
    update: set,
    turnStart,
    turnEnd: (error) => {
      if (engine === "codex") answer?.(ASK_REPLIED)
      prose.end()
      fresh()
      if (interrupted) note("Interrupted.")
      else if (error) say(`\x1b[31m${error}\x1b[0m\n`)
      set({
        ...idleTurn,
        error: interrupted ? null : (error ?? null),
      })
      title(false)
      if (!checkin) report(interrupted ? "turn-interrupted" : error ? "turn-failed" : "turn-complete")
      checkin = false
      compactingIdle = false
      interrupted = false
      pending.drain()
    },
    ask: (card: HeadlessAsk) => {
      fresh()
      say(`\x1b[33m? ${card.title}\x1b[0m\n`)
      for (const line of card.body) note(`  ${line}`)
      card.options.forEach((option, i) => say(`  ${i + 1}) ${option.label}\n`))
      set({ ask: card })
      report("awaiting-input", { waiting: "permission", note: card.title })
      return new Promise<string>((resolve) => {
        answer = (key) => {
          answer = null
          set({ ask: null })
          report("turn-start")
          resolve(key)
        }
      })
    },
    keep,
    session: (id) => {
      if (id === sessionId) return
      sessionId = id
      report(state.working ? "turn-start" : "session-start")
    },
  }

  let session: HeadlessSession
  try {
    session = await entry.headless.load().then((run) => run(rest, host))
  } catch (err) {
    say(`\x1b[31m${errorText(err)}\x1b[0m\n`)
    process.exit(1)
  }
  const locked = session.lockedModes ?? []
  set({
    mode: session.mode ?? state.mode,
    model: session.model ?? state.model,
    compactWindow: session.compactWindow ?? null,
    lockedModes: locked,
  })
  const back = modePath && (await restoreKeptMode(modePath, session, modes, name, say))
  if (back) {
    set({ mode: back })
    note(`mode: ${back}`)
  }

  const setMode = (mode: HeadlessMode): void => {
    const refuse = (message: string): void => {
      note(`mode not changed: ${message}`)
      set({ modeError: { mode, message, at: Date.now() } })
    }
    const blocked = !modes.includes(mode)
      ? `${name} has no ${mode} mode`
      : locked.includes(mode)
        ? LOCKED_MODE_MESSAGE
        : null
    if (blocked) {
      refuse(blocked)
      return
    }
    const before = state.mode
    try {
      if (modePath) keepMode(modePath, mode, true)
    } catch (err) {
      refuse(`the choice could not be saved, so it would be lost on a restart (${errorText(err)})`)
      return
    }
    session.setMode(mode).then(
      () => {
        set({ mode, modeError: null })
        note(`mode: ${mode}`)
        try {
          if (modePath) keepMode(modePath, mode)
        } catch {}
      },
      (err) => {
        try {
          if (modePath && before) keepMode(modePath, before)
        } catch {}
        refuse(errorText(err))
      },
    )
  }
  const interrupt = (hard: boolean) => {
    if (state.ask) answer?.("deny")
    if (busy()) {
      interrupted = true
      return void session.interrupt().catch(() => {})
    }
    if (hard) shutdown(0)
  }
  const control = (line: string): void => {
    let got: HeadlessControl
    try {
      got = JSON.parse(line) as HeadlessControl
    } catch {
      return
    }
    if (got.op === "follow-up") pending.add(got.id, got.text)
    else if (got.op === "send-now") pending.now(got.id)
    else if (got.op === "answer" && state.ask?.id === got.id && got.key === ASK_REPLIED) defer(got.own === true)
    else if (got.op === "answer" && state.ask?.id === got.id) answer?.(got.key)
    else if (got.op === "reply" && typeof got.text === "string" && got.text.trim()) reply(got.text, got.own === true)
    else if (got.op === "mode" && HEADLESS_MODES.includes(got.mode)) setMode(got.mode)
    else if (got.op === "model" && typeof got.model === "string" && got.model)
      session.setModel(got.model).then(
        () => set({ model: got.model, modelError: null }),
        (err) => {
          const message = errorText(err)
          note(`model not changed: ${message}`)
          set({ modelError: message })
        },
      )
    else if (
      got.op === "compactWindow" &&
      (got.window === null || typeof got.window === "number") &&
      session.setCompactWindow
    )
      session.setCompactWindow(got.window).then(
        () => set({ compactWindow: got.window }),
        (err) => note(`compact window not changed: ${errorText(err)}`),
      )
  }
  const stopControl = controlPath ? watchControl(controlPath, control) : () => {}

  let closing = false
  const shutdown = (code: number): void => {
    if (closing) return
    closing = true
    stopControl()
    session.close()
    if (timer) clearTimeout(timer)
    for (const path of [livePath, controlPath]) if (path) rmSync(path, { force: true })
    process.stdout.write("\x1b[?2004l")
    if (process.stdin.isTTY) process.stdin.setRawMode(false)
    void reporter
      .report("session-end", sessionId, "")
      .catch(() => {})
      .finally(() => {
        reporter.close()
        process.exit(code)
      })
  }

  const rulesNow = (): string => {
    try {
      return readFileSync(join(cwd, "AGENTS.md"), "utf8")
    } catch {
      return ""
    }
  }
  let rules = rulesNow()

  const submit = (text: string): void => {
    if (text === "/clear") set({ settled: "", text: "" })
    if (!state.working && text.includes(BOT_CHECKIN)) checkin = true
    turnStart()
    const now = rulesNow()
    const stale = text.includes(BOT_CHECKIN) && now !== rules
    if (stale) rules = now
    session.send(stale ? `${text}\n\n${BOT_RULES_CHANGED}` : text)
  }
  const feed = typedInput({
    echo: (text) => {
      out(withoutSentFrom(text))
      atLineStart = false
    },
    cycle: () => {
      const open = modes.filter((mode) => !locked.includes(mode))
      setMode(open[(open.indexOf(state.mode ?? "default") + 1) % open.length] as HeadlessMode)
    },
    interrupt,
    line: (text) => {
      say("\n")
      const words = text.trim()
      const picked = askPick(state.ask, words)
      if (picked) return void answer?.(picked.key)
      if (!words) return
      defer(true)
      submit(words)
    },
  })
  if (process.stdin.isTTY) process.stdin.setRawMode(true)
  process.stdin.setEncoding("utf8")
  process.stdin.on("data", (chunk: string) => feed(chunk))
  process.stdin.on("end", () => shutdown(0))
  process.on("SIGTERM", () => shutdown(0))
  process.on("SIGHUP", () => shutdown(0))

  say(`${name} (headless). Type a message and press Enter.\n`)
  report("session-start")
  process.stdout.write("\x1b[?2004h")
  write()
  title(false)
  if (session.prompt) {
    say(`> ${session.prompt}\n`)
    submit(session.prompt)
  }
  try {
    await session.done
  } catch (err) {
    fresh()
    say(`\x1b[31m${errorText(err)}\x1b[0m\n`)
    shutdown(1)
  }
  shutdown(0)
}
