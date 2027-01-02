import { randomUUID } from "node:crypto"
import { closeSync, mkdirSync, openSync, readSync, statSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { setRoveEnv } from "@sma1lboy/rove-daemon/compat-env.ts"
import { startFileWatchTrigger } from "@sma1lboy/rove-daemon/daemon/automations/file-watch-trigger.ts"
import { editMemory } from "../../bots/bot-files.ts"
import { consumeHandoff, takeHandoff, withFileNews, wrapHandoff } from "../../bots/chat-handoff.ts"
import {
  type Seat,
  botFilesNow,
  knowFilesFromHere,
  knowsFiles,
  memoryAtStart,
  takeFileNews,
  wroteFiles,
} from "../../bots/home/file-news.ts"
import { OPEN_TOPIC } from "../../bots/home/memory-lines.ts"
import { dropLook, keepLook } from "../../bots/home/open-look.ts"
import { wakeNote } from "../../bots/home/raised.ts"
import { unask } from "../../bots/home/unfinished.ts"
import { BOT_CHECKIN, botHome } from "../../bots/store.ts"
import { taskBot } from "../core/magpie-sessions.ts"
import { engineEntry } from "../core/registry.ts"
import { createDaemonReporter } from "../hooks/daemon-reporter.ts"
import type { EngineActivityDetail, EngineActivityKind } from "../hooks/hook-events.ts"
import { isGroupTab } from "../session/group-tab.ts"
import { thisBuild } from "./build.ts"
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
import { type HeadlessHost, type HeadlessSession, headlessControlPath, headlessLivePath } from "./live.ts"
import { messageIds } from "./message-ids.ts"
import { watchWake } from "./wake-watch.ts"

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

const LOOK_MS = 1000
const OWN_FILE = /\b(?:SOUL|MEMORY)\.md\b|\bmemory\//

export function watchOwnWrites(host: HeadlessHost, seat: Seat, engine: string): HeadlessHost {
  let last = botFilesNow(seat.botId)
  let earlier = last
  let readAt = 0
  let writing = ""
  const settle = (): void => {
    try {
      if (writing) wroteFiles(seat, engine, earlier, writing)
      const now = botFilesNow(seat.botId)
      if (writing || Date.now() - readAt >= LOOK_MS) {
        earlier = writing ? now : last
        readAt = Date.now()
      }
      last = now
    } catch {}
    writing = ""
  }
  const pass = (): void => {
    if (!writing && Date.now() - readAt >= LOOK_MS) settle()
  }
  return {
    ...host,
    turnStart: () => {
      pass()
      host.turnStart()
    },
    stream: (delta) => {
      pass()
      host.stream(delta)
    },
    moved: (phase) => {
      pass()
      host.moved?.(phase)
    },
    tool: (label, id) => {
      const mine = label && OWN_FILE.test(label) ? label : ""
      if (writing || !mine) settle()
      writing = mine
      host.tool(label, id)
    },
    turnEnd: (error) => {
      settle()
      host.turnEnd(error)
    },
  }
}

export function hostHandoff(
  engine: string,
  home: string,
  turn: HostTurnState,
  seat: Seat,
): HostHandoff & { readonly forgot: () => void } {
  const { botId, taskId, tabId } = seat
  let news: { readonly id: string; readonly seen: () => void } | null = null
  let fresh = !knowsFiles(seat, engine)
  const quietly = (step: () => void): void => {
    try {
      step()
    } catch {}
  }
  turn.accept = () => {
    const id = turn.handoff
    if (!id) return
    turn.handoff = null
    if (news?.id === id) quietly(news.seen)
    quietly(() => consumeHandoff(botId, taskId, tabId, id))
  }
  return {
    take: async (text) => {
      const ticket = await takeHandoff({ botId, taskId, tabId, engine, home, sessionId: turn.sessionId, text })
      if (text.startsWith("/compact")) fresh = true
      if (text.startsWith("/")) return ticket
      const index = fresh ? memoryAtStart(botId) : null
      const known = knowsFiles(seat, engine)
      if (!known) knowFilesFromHere(seat, engine)
      const found = known && !text.includes(BOT_CHECKIN) ? takeFileNews(seat, engine) : null
      const said = [index, found?.text].filter(Boolean).join("\n\n")
      if (!said) {
        fresh = false
        return ticket
      }
      const id = ticket?.id ?? randomUUID()
      news = {
        id,
        seen: () => {
          fresh = false
          found?.seen()
        },
      }
      return { id, text: ticket ? withFileNews(ticket.text, said) : wrapHandoff(id, said, text) }
    },
    forgot: () => {
      fresh = true
    },
    drop: () => {
      fresh = true
      turn.handoff = null
      quietly(() => knowFilesFromHere(seat, engine))
      quietly(() => consumeHandoff(botId, taskId, tabId))
    },
  }
}

function hostSeat(): Seat | null {
  const bot = taskBot()
  const taskId = process.env.ROVE_TASK_ID?.trim()
  const tabId = process.env.ROVE_TAB_ID?.trim()
  return bot && taskId && tabId ? { botId: bot.id, taskId, tabId } : null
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
  live.set({ starting: true, build: await thisBuild(engine) })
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
  const nudged = (ended: EngineActivityKind, since: number): void => {
    const bot = taskBot()
    if (bot && ended === "turn-failed") editMemory(bot.id, OPEN_TOPIC, (text) => unask(text, since))
    if (bot && ended === "turn-complete") keepLook(bot.id, Date.now())
  }

  const seat = hostSeat()
  const handoff = seat && !group ? hostHandoff(engine, cwd, turn, seat) : null
  if (seat && group && !knowsFiles(seat, engine)) knowFilesFromHere(seat, engine)
  let ownerWrote = (): void => {}
  const heard = (botId: string) => (): void => {
    dropLook(botId)
    ownerWrote()
  }
  const ids = seat && !group ? messageIds(heard(seat.botId)) : undefined
  const bridge = createHeadlessHostBridge({
    ids,
    engine,
    cwd,
    reacts: seat !== null,
    followUpsPath: keptPath,
    ...(group ? {} : { onFollowUps: (waiting) => live.set({ followUpsWaiting: waiting }) }),
    io,
    live,
    reporter,
    turn,
    report,
    nudged,
  })

  const told: HeadlessHost = {
    ...bridge.host,
    compacting: (active) => {
      if (active) handoff?.forgot()
      bridge.host.compacting(active)
    },
    compacted: () => {
      handoff?.forgot()
      bridge.host.compacted()
    },
  }
  const watch = seat && !group ? watchWake(told, turn, seat.botId) : null
  ownerWrote = watch?.ownerWrote ?? ownerWrote
  const host = seat ? watchOwnWrites(watch?.host ?? told, seat, engine) : told
  let session: HeadlessSession
  try {
    session = await entry.headless.load().then((run) => run(rest, host))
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
    beforeClose: () => {
      bridge.pending.stop()
      bridge.peers.stop()
    },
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
  turn.submit = createSubmitter({
    ids,
    cwd,
    live,
    turn,
    turnStart: bridge.turnStart,
    session,
    handoff,
    note: io.note,
    end: (error) => host.turnEnd(error),
    ...(seat && !group ? { wakeNote: () => wakeNote(seat.botId) } : {}),
  })
  const control = createControlDispatch({
    renew: () => shutdown(0),
    live,
    turn,
    pending: bridge.pending,
    peers: bridge.peers,
    defer: bridge.defer,
    reply: bridge.reply,
    setMode,
    session,
    io,
  })
  stopControl = controlPath ? watchControl(controlPath, control) : () => {}
  const { steer } = session
  if (steer && !group) {
    turn.steer = (text, id) =>
      (turn.opening ?? Promise.resolve()).then(() => steer(ids?.give(text, text, false, id) ?? text, id))
    turn.unsteer = session.unsteer
    turn.steersInto = session.steersInto ?? "step"
    live.set({ takesMidTurn: turn.steersInto })
  }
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
  bridge.peers.settled()
  try {
    await session.done
  } catch (err) {
    io.fresh()
    io.say(`\x1b[31m${errorText(err)}\x1b[0m\n`)
    shutdown(1)
  }
  shutdown(0)
}
