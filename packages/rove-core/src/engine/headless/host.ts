import { closeSync, mkdirSync, openSync, readSync, statSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { setRoveEnv } from "@sma1lboy/rove-daemon/compat-env.ts"
import { startFileWatchTrigger } from "@sma1lboy/rove-daemon/daemon/automations/file-watch-trigger.ts"
import { editMemory } from "../../bots/bot-files.ts"
import { consumeHandoff, takeHandoff } from "../../bots/chat-handoff.ts"
import { OPEN_TOPIC, unask } from "../../bots/home/unfinished.ts"
import { botHome } from "../../bots/store.ts"
import { taskBot } from "../core/magpie-sessions.ts"
import { engineEntry } from "../core/registry.ts"
import { createDaemonReporter } from "../hooks/daemon-reporter.ts"
import type { EngineActivityDetail, EngineActivityKind } from "../hooks/hook-events.ts"
import { isGroupTab } from "../session/group-tab.ts"
import { followUpsPath } from "./follow-ups.ts"
import {
  type HostHandoff,
  createControlDispatch,
  createHostShutdown,
  createModeSetter,
  createSubmitter,
  wireHostStdin,
} from "./host-control.ts"
import {
  type HostTurnState,
  askPick,
  createHeadlessHostBridge,
  createHostIO,
  createLiveState,
  errorText,
} from "./host-runtime.ts"
import { headlessModePath, isBotHome, restoreKeptMode } from "./kept-mode.ts"
import { type HeadlessSession, headlessControlPath, headlessLivePath } from "./live.ts"

const CONTROL_MS = 50

export { askPick }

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

function hostHandoff(engine: string, home: string, turn: HostTurnState): HostHandoff | null {
  const bot = taskBot()
  const taskId = process.env.ROVE_TASK_ID?.trim()
  const tabId = process.env.ROVE_TAB_ID?.trim()
  if (!bot || !taskId || !tabId) return null
  turn.accept = () => {
    const id = turn.handoff
    if (!id) return
    turn.handoff = null
    try {
      consumeHandoff(bot.id, taskId, tabId, id)
    } catch {}
  }
  return {
    take: (text) => takeHandoff({ botId: bot.id, taskId, tabId, engine, home, sessionId: turn.sessionId, text }),
    drop: () => {
      turn.handoff = null
      try {
        consumeHandoff(bot.id, taskId, tabId)
      } catch {}
    },
  }
}

function resolveHostPaths(cwd: string) {
  const taskId = process.env.ROVE_TASK_ID?.trim()
  const tabId = process.env.ROVE_TAB_ID?.trim()
  const group = isGroupTab(tabId)
  const bot = group ? taskBot() : undefined
  return {
    livePath: taskId && tabId ? headlessLivePath(taskId, tabId) : null,
    controlPath: taskId && tabId ? headlessControlPath(taskId, tabId) : null,
    keptPath: taskId && tabId ? followUpsPath(taskId, tabId) : null,
    modePath: taskId && tabId && (bot || isBotHome(cwd)) ? headlessModePath(taskId, group ? "tab-1" : tabId) : null,
    modeHome: bot ? botHome(bot.id) : cwd,
    group,
  }
}

export async function runHeadlessSubcommand(argv: readonly string[]): Promise<void> {
  const [engine = "", ...rest] = argv
  const entry = engineEntry(engine)
  if (!entry.headless) {
    process.stderr.write(`${engine || "this engine"} cannot run headless\n`)
    process.exit(2)
  }
  const modes = entry.headless.modes
  setRoveEnv("HEADLESS", "1")
  process.removeAllListeners("warning").on("warning", () => {})
  const name = entry.displayName
  const cwd = process.cwd()
  const { livePath, controlPath, keptPath, modePath, modeHome, group } = resolveHostPaths(cwd)

  const io = createHostIO(name)
  const reporter = createDaemonReporter(cwd, engine, group)
  const live = createLiveState(engine, modes, livePath)
  live.set({ starting: true })
  live.writeNow()
  const turn: HostTurnState = {
    sessionId: "",
    interrupted: false,
    checkin: false,
    since: 0,
    compactingIdle: false,
    handoff: null,
    stops: 0,
    accept: () => {},
    answer: null,
    submit: () => {},
    interrupt: () => {},
  }
  const report = (kind: EngineActivityKind, detail?: EngineActivityDetail, silent?: true): void =>
    void reporter.report(kind, turn.sessionId, "", detail, silent)
  const unsaid = (since: number): void => {
    const bot = taskBot()
    if (bot) editMemory(bot.id, OPEN_TOPIC, (text) => unask(text, since))
  }

  const bridge = createHeadlessHostBridge({
    engine,
    cwd,
    followUpsPath: keptPath,
    io,
    live,
    reporter,
    turn,
    report,
    unsaid,
  })

  let session: HeadlessSession
  try {
    session = await entry.headless.load().then((run) => run(rest, bridge.host))
  } catch (err) {
    io.say(`\x1b[31m${errorText(err)}\x1b[0m\n`)
    live.set({ error: errorText(err) })
    live.writeNow()
    process.exit(1)
  }
  const locked = session.lockedModes ?? []
  const back = modePath && (await restoreKeptMode(modePath, modeHome, session, modes, name, io.say))
  live.set({
    mode: back || (session.mode ?? live.get().mode),
    model: session.model ?? live.get().model,
    compactWindow: session.compactWindow ?? null,
    lockedModes: locked,
  })
  if (back) io.note(`mode: ${back}`)
  session.ready?.()

  const setMode = createModeSetter({ name, modes, locked, modePath: group ? null : modePath, session, io, live })
  let stopControl = () => {}
  const shutdown = createHostShutdown({
    stopControl: () => stopControl(),
    session,
    live,
    livePath,
    controlPath,
    reporter,
    turn,
  })

  turn.interrupt = (hard) => {
    turn.stops++
    live.set({ stopped: true })
    while (live.get().ask && turn.answer) turn.answer("deny")
    if (bridge.busy()) {
      turn.interrupted = true
      return void session.interrupt().catch(() => {})
    }
    if (hard) shutdown(0)
  }
  const handoff = group ? null : hostHandoff(engine, cwd, turn)
  turn.submit = createSubmitter({
    cwd,
    live,
    turn,
    turnStart: bridge.turnStart,
    session,
    handoff,
    note: io.note,
    end: (error) => bridge.host.turnEnd(error),
  })
  const control = createControlDispatch({
    live,
    turn,
    pending: bridge.pending,
    defer: bridge.defer,
    reply: bridge.reply,
    setMode,
    session,
    io,
  })
  stopControl = controlPath ? watchControl(controlPath, control) : () => {}
  live.set({ starting: undefined, ...(controlPath ? { took: [] } : {}) })
  wireHostStdin({ io, live, turn, modes, locked, setMode, defer: bridge.defer, shutdown })

  io.say(`${name} (headless). Type a message and press Enter.\n`)
  report("session-start")
  process.stdout.write("\x1b[?2004h")
  live.writeNow()
  io.title(false)
  if (session.prompt) {
    io.say(`> ${session.prompt}\n`)
    turn.submit(session.prompt)
  }
  bridge.pending.drain()
  try {
    await session.done
  } catch (err) {
    io.fresh()
    io.say(`\x1b[31m${errorText(err)}\x1b[0m\n`)
    shutdown(1)
  }
  shutdown(0)
}
