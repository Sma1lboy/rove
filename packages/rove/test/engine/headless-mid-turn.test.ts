import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import { runClaudeHeadless } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/headless.ts"
import { runCodexHeadless } from "@sma1lboy/rove-core/engine/adapters/codex-local/headless.ts"
import { createControlDispatch } from "@sma1lboy/rove-core/engine/headless/host-control.ts"
import {
  type HostTurnState,
  type LiveStateStore,
  createHeadlessHostBridge,
} from "@sma1lboy/rove-core/engine/headless/host-runtime.ts"
import type { HeadlessHost, HeadlessLive, HeadlessSession } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { afterEach, expect, it, vi } from "vitest"

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const noop: unknown = new Proxy(() => {}, { get: () => noop, apply: () => undefined })

function busyBot(
  engine?: Partial<Pick<HostTurnState, "steer" | "unsteer" | "steersInto">>,
  watching = false,
  followUpsPath: string | null = null,
) {
  const steered: string[] = []
  const submitted: string[] = []
  let interrupts = 0
  let state = { engine: "claude", working: true, text: "", settled: "", tool: null, ask: null } as unknown as Omit<
    HeadlessLive,
    "pid"
  >
  const live: LiveStateStore = {
    get: () => state,
    set: (patch) => {
      state = { ...state, ...patch }
    },
    writeNow: () => {},
    clearTimer: () => {},
  }
  const turn = {
    handoff: null,
    stops: 0,
    checkin: false,
    interrupted: false,
    accept: () => {},
    answer: null,
    submit: (text: string) => {
      submitted.push(text)
      live.set({ working: true })
    },
    interrupt: () => {
      interrupts++
      turn.interrupted = true
    },
    steer: async (text: string) => {
      steered.push(text)
      return true
    },
    unsteer: async () => true,
    ...engine,
  } as unknown as HostTurnState
  const bridge = createHeadlessHostBridge({
    engine: "claude",
    cwd: "/tmp",
    io: noop as never,
    live,
    reporter: { report: async () => {}, raiseGate: async () => true, ownerWatching: async () => watching } as never,
    followUpsPath,
    turn,
    report: () => {},
    onFollowUps: (waiting) => live.set({ followUpsWaiting: waiting }),
  })
  const control = createControlDispatch({
    live,
    turn,
    pending: bridge.pending,
    peers: bridge.peers,
    defer: bridge.defer,
    reply: bridge.reply,
    setMode: () => {},
    session: {} as HeadlessSession,
    io: noop as never,
  })
  const op = async (line: object) => {
    control(JSON.stringify(line))
    await settle()
  }
  const waiting = () => (live.get().followUpsWaiting ?? []).map((one) => one.id)
  const sent = () => (live.get().followUpsSent ?? []).map((one) => one.id)
  return {
    host: bridge.host,
    peers: bridge.peers,
    op,
    live,
    turn,
    steered,
    submitted,
    waiting,
    sent,
    interrupts: () => interrupts,
  }
}

it("a message sent while the bot works goes to the engine at once, and stays in the queue until the engine reads it", async () => {
  const bot = busyBot()
  await bot.op({ op: "follow-up", id: "a", text: "use the other branch" })
  expect(bot.steered).toEqual(["use the other branch"])
  expect(bot.live.get().followUpsWaiting).toEqual([{ id: "a", text: "use the other branch", step: true }])
  expect(bot.sent()).toEqual([])

  bot.host.read("a")
  expect([bot.waiting(), bot.sent(), bot.live.get().working]).toEqual([[], ["a"], true])
  bot.live.set({ working: false })
  bot.host.turnEnd()
  expect([bot.submitted, bot.interrupts()]).toEqual([[], 0])
})

it("a message the turn ended on is not sent twice: the engine opens its next turn with it", async () => {
  const bot = busyBot()
  await bot.op({ op: "follow-up", id: "a", text: "one more thing" })
  bot.host.turnEnd()
  expect(bot.submitted).toEqual([])
  bot.host.read("a")
  expect([bot.waiting(), bot.live.get().working]).toEqual([[], true])
})

it("a message the engine accepted but let go of when the turn stopped is sent when it can be", async () => {
  const bot = busyBot({ steersInto: "now", unsteer: async () => false })
  await bot.op({ op: "follow-up", id: "a", text: "and the tests" })
  expect(bot.live.get().followUpsWaiting?.[0]).toMatchObject({ id: "a", taken: true })
  bot.host.unread("a")
  bot.host.turnEnd()
  expect(bot.submitted).toEqual(["and the tests"])
})

it("takes a message back only while the engine has not read it", async () => {
  const bot = busyBot()
  await bot.op({ op: "follow-up", id: "a", text: "first" })
  await bot.op({ op: "cancel-follow-up", id: "a", token: "t1" })
  expect(bot.waiting()).toEqual([])
  bot.turn.unsteer = async () => false
  await bot.op({ op: "follow-up", id: "b", text: "second" })
  await bot.op({ op: "cancel-follow-up", id: "b", token: "t2" })
  expect(bot.waiting()).toEqual(["b"])
  expect(bot.live.get().followUpAcks).toEqual([
    { token: "t1", ok: true },
    { token: "t2", ok: false, reason: "sending" },
  ])
})

it("waits for the end of the turn when asked to, when it is a command, and when the engine cannot take it", async () => {
  const bot = busyBot()
  await bot.op({ op: "follow-up", id: "held", text: "after that, open the PR", when: "turnEnd" })
  await bot.op({ op: "follow-up", id: "step", text: "skip the docs" })
  await bot.op({ op: "follow-up", id: "command", text: "/compact" })
  expect(bot.steered).toEqual(["skip the docs"])
  bot.host.read("step")
  bot.host.turnEnd()
  expect(bot.submitted).toEqual(["after that, open the PR"])

  const older = busyBot({ steer: undefined })
  await older.op({ op: "follow-up", id: "a", text: "hello" })
  expect(older.live.get().followUpsWaiting).toEqual([{ id: "a", text: "hello" }])
  older.host.turnEnd()
  expect(older.submitted).toEqual(["hello"])
})

it("tries again at the next step when the turn could not take the message yet", async () => {
  const takes = vi.fn<NonNullable<HostTurnState["steer"]>>().mockResolvedValueOnce(false).mockResolvedValue(true)
  const bot = busyBot({ steer: takes })
  await bot.op({ op: "follow-up", id: "a", text: "hello" })
  expect(bot.live.get().followUpsWaiting?.[0]?.step).toBeUndefined()
  bot.host.tool("Bash ls")
  await settle()
  expect(bot.live.get().followUpsWaiting?.[0]?.step).toBe(true)
})

it("Send now stops the turn and goes in ahead of messages the engine was already holding", async () => {
  const bot = busyBot()
  await bot.op({ op: "follow-up", id: "a", text: "first" })
  await bot.op({ op: "follow-up", id: "b", text: "urgent", when: "now" })
  expect([bot.interrupts(), bot.waiting()]).toEqual([1, ["b", "a"]])
  bot.host.turnEnd()
  await settle()
  expect([bot.submitted, bot.steered]).toEqual([["urgent"], ["first", "first"]])
})

it("a message written before a question opened does not wait for its answer; the question moves to the Inbox", async () => {
  const bot = busyBot()
  await bot.op({ op: "follow-up", id: "a", text: "my dog is called Rex" })
  const card = {
    id: "q",
    title: "Tea or coffee?",
    body: [],
    options: [{ key: "0", label: "Tea" }],
    question: true,
  } as const
  await expect(bot.host.ask(card)).resolves.toBe("replied")
  expect(bot.live.get().ask).toBeNull()
})

const tea = (id = "q") =>
  ({ id, title: "Tea or coffee?", body: [], options: [{ key: "0", label: "Tea" }], question: true }) as const
const peerSays = (id: string) => ({ op: "message", id, text: `[ROVE PEER] ${id}`, peer: true })

it("another session's message waits while the owner is looking at a question, and goes in after the answer", async () => {
  const bot = busyBot(undefined, true)
  const answer = bot.host.ask(tea())
  await bot.op(peerSays("a"))
  await bot.op(peerSays("a"))
  await bot.op(peerSays("b"))
  expect([bot.live.get().ask?.id, bot.submitted]).toEqual(["q", []])
  expect(bot.live.get().took?.map((one) => one.id)).toEqual(["a", "b"])

  await bot.op({ op: "answer", id: "q", key: "0" })
  await settle()
  expect(await answer).toBe("0")
  expect(bot.steered).toEqual(["[ROVE PEER] a", "[ROVE PEER] b"])
})

it("the owner's own message goes in at once, ahead of the ones waiting", async () => {
  const bot = busyBot(undefined, true)
  const answer = bot.host.ask(tea())
  await bot.op(peerSays("a"))
  await bot.op({ op: "message", id: "own", text: "coffee, no sugar", own: true })
  await settle()
  expect(await answer).toBe("said")
  expect([bot.submitted, bot.steered]).toEqual([["coffee, no sugar"], ["[ROVE PEER] a"]])
})

it("a next question that opens right after the answer keeps the message waiting", async () => {
  const bot = busyBot(undefined, true)
  const next = bot.host.ask(tea("q1")).then(() => bot.host.ask(tea("q2")))
  await bot.op(peerSays("a"))
  await bot.op({ op: "answer", id: "q1", key: "0" })
  await settle()
  expect([bot.live.get().ask?.id, bot.submitted]).toEqual(["q2", []])
  await bot.op({ op: "answer", id: "q2", key: "0" })
  await settle()
  expect([await next, bot.steered]).toEqual(["0", ["[ROVE PEER] a"]])
})

it("nobody looking: another session's message goes in at once and the question moves to the Inbox", async () => {
  const bot = busyBot(undefined, false)
  const answer = bot.host.ask(tea())
  await bot.op(peerSays("a"))
  expect([await answer, bot.submitted]).toEqual(["replied", ["[ROVE PEER] a"]])
})

it("after ten minutes without an answer the message goes in and the question moves to the Inbox", async () => {
  vi.useFakeTimers()
  const bot = busyBot(undefined, true)
  const answer = bot.host.ask(tea())
  void bot.op(peerSays("a"))
  await vi.advanceTimersByTimeAsync(10 * 60_000 - 1)
  expect(bot.submitted).toEqual([])
  await vi.advanceTimersByTimeAsync(1)
  expect([await answer, bot.submitted]).toEqual(["replied", ["[ROVE PEER] a"]])
})

it("a message still waiting when the bot stops goes in once after it starts again", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "rove-peers-")), "t.follow-ups")
  const before = busyBot(undefined, true, path)
  void before.host.ask(tea())
  await before.op(peerSays("a"))
  before.peers.stop()
  await before.op({ op: "answer", id: "q", key: "deny" })
  await settle()
  expect(before.submitted).toEqual([])
  for (const expected of [["[ROVE PEER] a"], []]) {
    const after = busyBot(undefined, true, path)
    after.peers.settled()
    await settle()
    expect(after.steered).toEqual(expected)
  }
})

it("a message the engine had not read when the bot died goes to the next engine once, and one it had read does not", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "rove-unread-")), "t.follow-ups")
  const before = busyBot(undefined, false, path)
  await before.op({ op: "message", id: "a", text: "and the footer" })
  await before.op({ op: "message", id: "b", text: "then the header" })
  before.host.read("a")
  expect([before.steered, before.submitted]).toEqual([["and the footer", "then the header"], []])
  expect([before.waiting(), before.sent()]).toEqual([[], []])

  for (const expected of [["then the header"], []]) {
    const after = busyBot(undefined, false, path)
    after.host.turnEnd()
    expect(after.submitted).toEqual(expected)
  }
})

it("the owner's message turns a silent check-in into a turn they can see", async () => {
  const bot = busyBot()
  bot.live.set({ working: false, checkin: true })
  bot.turn.checkin = true
  await bot.op({ op: "follow-up", id: "a", text: "are you there" })
  bot.host.read("a")
  expect([bot.turn.checkin, bot.live.get().checkin, bot.live.get().working]).toEqual([false, false, true])
})

const quietHost = (seen: { read: string[]; ended: number; unread?: string[] }) =>
  new Proxy({} as HeadlessHost, {
    get: (_t, key) =>
      key === "cwd"
        ? tmpdir()
        : key === "read" || key === "unread"
          ? (id: string) => seen[key]?.push(id)
          : key === "turnEnd"
            ? () => seen.ended++
            : () => {},
  })

function onPath(name: string, script: string): void {
  const bin = mkdtempSync(join(tmpdir(), `rove-${name}-`))
  writeFileSync(join(bin, name), script, { mode: 0o755 })
  vi.stubEnv("PATH", `${bin}${delimiter}${process.env.PATH}`)
  vi.stubEnv("HOME", bin)
}

const CLAUDE = String.raw`#!/usr/bin/env node
const send = (m) => process.stdout.write(JSON.stringify(m) + "\n")
const life = (command_uuid, state) => send({ type: "command_lifecycle", command_uuid, state })
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line)
  if (m.type === "control_request") {
    const response = m.request.subtype === "cancel_async_message" ? { cancelled: true } : { commands: [], models: [] }
    return send({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response } })
  }
  if (m.type !== "user") return
  if (!m.uuid) return send({ type: "system", subtype: "init", session_id: "s", capabilities: ["msg_lifecycle_v1"] })
  life(m.uuid, "queued")
  if (m.priority === "next" && m.message.content === "skip the docs") life(m.uuid, "started")
})
`

it("Claude gets the message for its next step, says when it reads it, and gives back one it has not read", async () => {
  onPath("claude", CLAUDE)
  vi.stubEnv("ANTHROPIC_BASE_URL", "http://127.0.0.1:1")
  const seen = { read: [] as string[], ended: 0 }
  const session = await runClaudeHeadless([], quietHost(seen))
  const early = session.steer?.("and the tests", "b")
  session.send("run the suite")
  expect(await early).toBe(true)
  expect(await session.steer?.("skip the docs", "a")).toBe(true)
  await vi.waitFor(() => expect(seen.read).toEqual(["a"]))
  expect([await session.unsteer?.("a"), await session.unsteer?.("b")]).toEqual([false, true])
  session.close()
})

const CODEX = String.raw`#!/usr/bin/env node
const send = (m) => process.stdout.write(JSON.stringify(m) + "\n")
let turns = 0
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line)
  const tell = (method, params) => send({ method, params: { threadId: "th", ...params } })
  if (m.method === "thread/start") return send({ id: m.id, result: { thread: { id: "th" } } })
  if (m.id) send({ id: m.id, result: {} })
  if (m.method === "turn/start") {
    tell("turn/started", { turn: { id: "t" + ++turns } })
    if (JSON.stringify(m.params.input).includes("story"))
      tell("item/started", { turnId: "t1", item: { id: "w", type: "agentMessage", text: "" } })
    if (turns === 2) {
      tell("item/completed", { turnId: "t2", item: { id: "x", type: "agentMessage", text: JSON.stringify(m.params.input) } })
      tell("turn/completed", { turn: { id: "t2", status: "completed" } })
    }
  }
  if (m.method === "turn/steer" && !JSON.stringify(m.params.input).includes("not reached"))
    tell("item/started", { turnId: "t1", item: { id: "u", type: "userMessage", clientId: m.params.clientUserMessageId } })
  if (m.method === "turn/interrupt") tell("turn/completed", { turn: { id: "t1", status: "interrupted" } })
})
`

it("stopping Codex loses no message: one in the conversation is answered, one it had only accepted is given back", async () => {
  onPath("codex", CODEX)
  const seen = { read: [] as string[], unread: [] as string[], ended: 0 }
  const session = await runCodexHeadless([], quietHost(seen))
  expect(await session.steer?.("too early", "z")).toBe(false)
  session.send("run the suite")
  await vi.waitFor(async () => expect(await session.steer?.("what is 6 times 7", "a")).toBe(true))
  await vi.waitFor(() => expect(seen.read).toEqual(["a"]))
  expect(await session.steer?.("not reached", "b")).toBe(true)
  await session.interrupt()
  await vi.waitFor(() => expect(seen.ended).toBe(2))
  expect([seen.read, seen.unread]).toEqual([["a"], ["b"]])
  session.close()
})

it("Codex finishes the reply it is writing before it is given a message, which can be taken back until then", async () => {
  onPath("codex", CODEX)
  const seen = { read: [] as string[], ended: 0, writing: false }
  const session = await runCodexHeadless(
    [],
    new Proxy(quietHost(seen), {
      get: (host, key) =>
        key === "turnStart"
          ? () => {
              seen.writing = true
            }
          : host[key as keyof HeadlessHost],
    }),
  )
  session.send("write a story")
  await vi.waitFor(() => expect(seen.writing).toBe(true))
  await settle()
  const first = session.steer?.("never mind", "a")
  const second = session.steer?.("shorter please", "b")
  await settle()
  expect(await session.unsteer?.("a")).toBe(true)
  expect(seen.read).toEqual([])
  await session.interrupt()
  expect([await first, await second]).toEqual([true, false])
  expect(seen.read).toEqual([])
  session.close()
})

it("a bot that moved to a new version still says why its last turn failed, unless a turn began since", async () => {
  const error = "Individual quota reached. Resets in 1h17m3s."
  const bot = busyBot()
  bot.live.set({ engine: "antigravity", working: false })
  await bot.op({ op: "moved", at: 1000, error })
  expect(bot.live.get()).toMatchObject({ movedAt: 1000, error, failure: { cause: "usageLimit" } })
  bot.live.set({ movedAt: 2000, error: null, failure: null })
  await bot.op({ op: "moved", at: 1000, error })
  expect(bot.live.get()).toMatchObject({ movedAt: 2000, error: null })
})
