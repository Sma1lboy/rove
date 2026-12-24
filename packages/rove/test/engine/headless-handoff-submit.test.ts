import { appendFile, mkdir, mkdtemp, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { readThread, switchedThread, threadKey, updateThread } from "@sma1lboy/rove-core/bots/chat-chain.ts"
import { consumeHandoff, takeHandoff } from "@sma1lboy/rove-core/bots/chat-handoff.ts"
import { BOT_CHECKIN, botHome } from "@sma1lboy/rove-core/bots/store.ts"
import { encodeCwd } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history.ts"
import { type HostHandoff, createSubmitter } from "@sma1lboy/rove-core/engine/headless/host-control.ts"
import {
  type HostTurnState,
  type LiveStateStore,
  createHeadlessHostBridge,
} from "@sma1lboy/rove-core/engine/headless/host-runtime.ts"
import type { HeadlessSession } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const BOT = "submit-bot"
const OLD = "0a5bc960-dca3-4d96-84e0-e3ec2e01d199"
const key = threadKey("task", "tab-1")
let home: string

beforeEach(async () => {
  const root = await mkdtemp(path.join(tmpdir(), "rove-submit-"))
  home = path.join(root, "home")
  vi.stubEnv("CLAUDE_CONFIG_DIR", root)
  const dir = path.join(root, "projects", encodeCwd(home))
  await mkdir(dir, { recursive: true })
  const file = path.join(dir, `${OLD}.jsonl`)
  const line = (role: string, content: string) =>
    `${JSON.stringify({ timestamp: "2026-01-01T00:00:00Z", message: { role, content } })}\n`
  await appendFile(file, line("user", "draw the weekly chart") + line("assistant", "drawn"))
  const size = (await stat(file)).size
  await mkdir(botHome(BOT), { recursive: true })
  const start = { chain: [{ engine: "claude", protocol: "claude", sessionId: OLD, at: 1 }], past: [] }
  updateThread(
    BOT,
    key,
    () => switchedThread(start, { id: size, line: size }, { engine: "codex", protocol: "codex" }, () => true).thread,
  )
})
afterEach(() => vi.unstubAllEnvs())

function rig(opts: { readonly take?: HostHandoff["take"]; readonly send?: (text: string) => void } = {}) {
  const sent: string[] = []
  const notes: string[] = []
  let state: ReturnType<LiveStateStore["get"]> = { working: false } as ReturnType<LiveStateStore["get"]>
  const live: LiveStateStore = {
    get: () => state,
    set: (patch) => {
      state = { ...state, ...patch }
    },
    writeNow: () => {},
    clearTimer: () => {},
  }
  const turn = { sessionId: "", handoff: null, stops: 0, checkin: false } as unknown as HostTurnState
  turn.accept = () => {
    const id = turn.handoff
    if (!id) return
    turn.handoff = null
    consumeHandoff(BOT, "task", "tab-1", id)
  }
  const handoff: HostHandoff = {
    take:
      opts.take ??
      ((text) =>
        takeHandoff({ botId: BOT, taskId: "task", tabId: "tab-1", engine: "codex", home, sessionId: "", text })),
    drop: () => {
      turn.handoff = null
      consumeHandoff(BOT, "task", "tab-1")
    },
  }
  const session = {
    send: (text: string) => {
      opts.send?.(text)
      sent.push(text)
    },
  } as unknown as HeadlessSession
  const submit = createSubmitter({
    cwd: home,
    live,
    turn,
    turnStart: () => {},
    session,
    handoff,
    note: (t) => notes.push(t),
  })
  return { submit, sent, notes, turn, live }
}

const done = (sent: readonly string[], notes: readonly string[], n: number) =>
  vi.waitFor(() => expect(sent.length + notes.length).toBeGreaterThanOrEqual(n))
const carries = (text: string) => text.includes("<rove-handoff")

it("the first message after a switch carries the handoff once, even from a relayed source, and the next one doesn't", async () => {
  const { submit, sent, notes, turn } = rig()
  submit("[ROVE PEER] the nightly run is done")
  submit("and one more thing")
  await done(sent, notes, 2)
  expect(sent.map(carries)).toEqual([true, false])
  expect(sent[0]).toContain("draw the weekly chart")
  expect(sent[0]?.endsWith("\n\n[ROVE PEER] the nightly run is done")).toBe(true)
  turn.accept()
  expect(readThread(BOT, key)?.pending).toBeUndefined()
})

it("a message whose turn failed leaves the handoff for the next message", async () => {
  const { submit, sent, notes, turn } = rig()
  submit("first")
  await done(sent, notes, 1)
  turn.handoff = null
  submit("second")
  await done(sent, notes, 2)
  expect(sent.map(carries)).toEqual([true, true])
})

it("a send that throws says so, releases the claim, and the next message carries the handoff", async () => {
  let fail = true
  const { submit, sent, notes, live } = rig({
    send: () => {
      if (fail) throw new Error("engine gone")
    },
  })
  submit("first")
  await done(sent, notes, 1)
  expect(notes.some((n) => n.includes("not sent: engine gone"))).toBe(true)
  expect(live.get().error).toBe("engine gone")
  fail = false
  submit("second")
  await done(sent, notes, 2)
  expect(sent.map(carries)).toEqual([true])
})

it("a handoff that can't be prepared fails that message visibly instead of sending it bare, and the next one retries", async () => {
  let broken = true
  const real = (text: string) =>
    takeHandoff({ botId: BOT, taskId: "task", tabId: "tab-1", engine: "codex", home, sessionId: "", text })
  const { submit, sent, notes, live } = rig({
    take: async (text) => (broken ? Promise.reject(new Error("locked")) : real(text)),
  })
  submit("hello")
  await done(sent, notes, 1)
  expect(sent).toEqual([])
  expect(notes.some((n) => n.startsWith("not sent:") && n.includes("retry"))).toBe(true)
  expect(live.get()).toMatchObject({ working: false })
  expect(readThread(BOT, key)?.pending).toBeDefined()
  broken = false
  submit("hello")
  await done(sent, notes, 2)
  expect(sent.map(carries)).toEqual([true])
})

it("Stop while the handoff is being prepared drops that message and keeps the handoff", async () => {
  let release = () => {}
  const gate = new Promise<void>((r) => {
    release = r
  })
  const real = (text: string) =>
    takeHandoff({ botId: BOT, taskId: "task", tabId: "tab-1", engine: "codex", home, sessionId: "", text })
  const { submit, sent, notes, turn } = rig({ take: async (text) => gate.then(() => real(text)) })
  submit("hello")
  turn.stops++
  release()
  await done(sent, notes, 1)
  expect(sent).toEqual([])
  expect(notes).toContain("Stopped before it was sent.")
  expect(readThread(BOT, key)?.pending).toBeDefined()
})

it("/clear drops the handoff so the fresh conversation starts clean", async () => {
  const { submit, sent, notes } = rig()
  submit("/clear")
  submit("hello")
  await done(sent, notes, 2)
  expect(sent).toEqual(["/clear", "hello"])
  expect(readThread(BOT, key)?.pending).toBeUndefined()
})

function hostRig(take: HostHandoff["take"]) {
  const sent: string[] = []
  const notes: string[] = []
  const reports: string[] = []
  const noop: unknown = new Proxy(() => {}, { get: () => noop, apply: () => undefined })
  let state = { working: false } as ReturnType<LiveStateStore["get"]>
  const live: LiveStateStore = {
    get: () => state,
    set: (patch) => {
      state = { ...state, ...patch }
    },
    writeNow: () => {},
    clearTimer: () => {},
  }
  const turn = {
    sessionId: "",
    handoff: null,
    stops: 0,
    checkin: false,
    interrupted: false,
  } as unknown as HostTurnState
  turn.accept = () => {}
  turn.answer = null
  const bridge = createHeadlessHostBridge({
    engine: "codex",
    cwd: home,
    io: noop as never,
    live,
    reporter: { report: async () => {}, raiseGate: async () => false } as never,
    turn,
    report: (kind) => reports.push(kind),
  })
  turn.interrupt = () => {
    turn.stops++
    if (bridge.busy()) turn.interrupted = true
  }
  const handoff: HostHandoff = {
    take,
    drop: () => {
      turn.handoff = null
      consumeHandoff(BOT, "task", "tab-1")
    },
  }
  const session = { send: (text: string) => void sent.push(text) } as unknown as HeadlessSession
  turn.submit = createSubmitter({
    cwd: home,
    live,
    turn,
    turnStart: bridge.turnStart,
    session,
    handoff,
    note: (text) => notes.push(text),
    end: (error) => bridge.host.turnEnd(error),
  })
  return { bridge, sent, notes, reports, turn }
}

const realTake = (text: string) =>
  takeHandoff({ botId: BOT, taskId: "task", tabId: "tab-1", engine: "codex", home, sessionId: "", text })

it("a check-in whose handoff can't be prepared ends its turn, so the queued next message goes out carrying the handoff", async () => {
  let broken = true
  const { bridge, sent, notes } = hostRig(async (text) =>
    broken ? Promise.reject(new Error("locked")) : realTake(text),
  )
  bridge.reply(`${BOT_CHECKIN}Nobody wrote this and the owner does not see it. Reply with exactly [quiet].`)
  await done(sent, notes, 1)
  expect(sent).toEqual([])
  expect(bridge.busy()).toBe(false)
  broken = false
  bridge.pending.add("next", "are we still on for friday")
  await done(sent, notes, 2)
  expect(sent.map(carries)).toEqual([true])
  expect(sent[0]).toContain("draw the weekly chart")
})

it("a message whose handoff can't be prepared reports a failed turn and lets the queue move on", async () => {
  let takes = 0
  const { bridge, sent, notes, reports } = hostRig(async (text) =>
    takes++ === 0 ? Promise.reject(new Error("locked")) : realTake(text),
  )
  bridge.reply("first")
  bridge.pending.add("queued", "second")
  await done(sent, notes, 2)
  expect(reports).toContain("turn-failed")
  expect(sent.map(carries)).toEqual([true])
  expect(sent[0]?.endsWith("second")).toBe(true)
})

it("/clear while a message is being prepared drops that message, so the old handoff never goes out after it", async () => {
  let release = () => {}
  const gate = new Promise<void>((r) => {
    release = r
  })
  const { bridge, sent, notes, turn } = hostRig(async (text) => gate.then(() => realTake(text)))
  turn.submit("hello")
  turn.submit("/clear")
  release()
  await done(sent, notes, 2)
  expect(sent).toEqual(["/clear"])
  expect(bridge.busy()).toBe(false)
  expect(readThread(BOT, key)?.pending).toBeUndefined()
})
