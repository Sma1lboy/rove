import { mkdirSync, mkdtempSync, readFileSync, readdirSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type ChainSegment, readThread, threadKey, updateThread } from "@sma1lboy/rove-core/bots/chat-chain.ts"
import { botHome } from "@sma1lboy/rove-core/bots/store.ts"
import { patchStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { type EngineTab, leftSessions } from "@sma1lboy/rove-core/tabs/terminal-tab-shapes.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const host = vi.hoisted(() => ({
  alive: true,
  immortal: false,
  listed: true,
  tree: [7] as number[] | null,
  asked: [] as string[],
}))
vi.mock("@sma1lboy/rove-core/engine/session/hosted-session.ts", async (original) => {
  const rpc = {
    request: async (name: string) => {
      if (name !== "pty.list") host.asked.push(name)
      if (name === "pty.kill") {
        host.alive = host.immortal && host.alive
        return { ended: !host.immortal }
      }
      if (name !== "pty.list") return {}
      if (!host.listed) throw new Error("host closed the connection")
      return { sessions: [{ key: "t1::tab-1", alive: host.alive, pid: 7, command: ["claude"] }] }
    },
  }
  return { ...(await original<object>()), ensureHostedSessionHost: async () => ({ rpc, close() {} }) }
})

const background = vi.hoisted(() => ({ running: false as boolean | "unknown" }))
vi.mock("@sma1lboy/rove-core/engine/session/background-running.ts", () => ({
  commandsRunning: async () => background.running,
}))
vi.mock("@sma1lboy/rove-core/engine/session/process-tree.ts", () => ({
  treeOf: async () => host.tree ?? Promise.reject(new Error("no ps")),
  signal() {},
}))

import { type ApiError, type ApiRuntime, invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { joinTaskTabs } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { stubRuntime, taskFixture } from "./api-handler-fixtures.ts"
import { type TabsDaemon, tabsDaemon } from "./tabs-daemon-fake.ts"

const SID = "11111111-1111-4111-8111-111111111111"
const at = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString()
const said = (uuid: string, parentUuid: string | null, type: "user" | "assistant", text: string, n: number) =>
  `${JSON.stringify({
    type,
    uuid,
    parentUuid,
    sessionId: SID,
    timestamp: at(n),
    message: { role: type, content: type === "user" ? text : [{ type: "text", text }] },
  })}\n`

let home: string
let folder: string
let daemon: TabsDaemon
let files: string
let activity: string
let connector: "bot" | undefined
let queue: { id: string; tabId: string; text: string; notice?: true; aside?: true }[]
let events: Record<string, unknown>[]
let fail: { rewind?: string; revive?: number; lost?: boolean }
let undoPoints: object[]
let withHand = false
let checkpointList: () => object
let opened: EngineTab["sessionId"][]
let whileClosed: object[]
let whenWritten: { rewinds: EngineTab["rewinds"]; queue: object[] }[]
let asks: unknown[]
const saved = new Map<number, string>()

const row = () => daemon.tabs("t1")?.tabs[0] as EngineTab
const rowIs = (set: object) =>
  daemon.client.request("tabs.apply", { taskId: "t1", ops: [{ op: "patch", id: "tab-1", set, unset: [] }] })
const state = () => ({ files, row: row(), engine: opened.at(-1) ?? SID, alive: host.alive })
const plan = (extra: object = {}) => ({
  target: { n: 4 },
  token: "tok",
  commits: 0,
  pushed: 0,
  files: [{ path: "a.ts", change: "modified", owner: "mine", reverts: true }],
  ...extra,
})
let planned: () => object

const runtime = (): ApiRuntime =>
  stubRuntime({
    reviveTab: async (_client, _target, tabId) => {
      whileClosed.push(shownAs())
      if (fail.revive && fail.revive-- > 0) throw new Error("engine is not installed")
      const { sessionId } = daemon.tabs("t1")?.tabs.find((tab) => tab.id === tabId) as EngineTab
      opened.push(sessionId)
      host.alive = true
      return { revived: true, resumed: sessionId !== undefined }
    },
  })
const shownAs = () => {
  const [tab] = joinTaskTabs(daemon.tabs("t1"), "t1", [{ key: "t1::tab-1", alive: host.alive }])
  return { alive: tab?.alive, engineAlive: tab?.engineAlive }
}
const run = (verb: string, ...args: string[]) =>
  invokeVerb(verb, ["--task-id", "t1", "--tab", "tab-1", ...args], {
    client: daemon.client,
    runtime: runtime(),
  }) as Promise<Record<string, unknown>>
const failure = (work: Promise<unknown>) =>
  work.then(
    () => expect.unreachable("should have failed"),
    (err: ApiError) => err,
  )

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-api-rewind-"))
  for (const key of ["HOME", "USERPROFILE", "ROVE_HOME_DIR"]) vi.stubEnv(key, home)
  vi.stubEnv("CLAUDE_CONFIG_DIR", "")
  folder = join(home, ".claude", "projects", "-wt-t1")
  mkdirSync(folder, { recursive: true })
  writeFileSync(
    join(folder, `${SID}.jsonl`),
    said("u1", null, "user", "first", 1) +
      said("a1", "u1", "assistant", "one", 2) +
      said("u2", "a1", "user", "second", 3) +
      said("a2", "u2", "assistant", "two", 4),
  )
  host.alive = true
  host.immortal = false
  host.listed = true
  host.tree = [7]
  host.asked = []
  files = "after second"
  activity = "idle"
  connector = undefined
  queue = []
  events = []
  asks = []
  fail = {}
  undoPoints = []
  checkpointList = () => ({ checkpoints: undoPoints })
  opened = []
  whileClosed = []
  whenWritten = []
  saved.clear()
  saved.set(4, "before second")
  planned = plan
  daemon = tabsDaemon({
    seed: {
      t1: {
        tabs: [{ kind: "engine", id: "tab-1", title: null, ordinal: 1, sessionId: SID, spawned: true }],
        activeId: "tab-1",
        nextOrdinal: 2,
      },
    },
    extra: {
      "task.get": () => ({ task: taskFixture({ repo: "/repo/x", connector }) }),
      "task.list": () => ({ tasks: [taskFixture()] }),
      "debug.inspect": () => ({ activity: { tabs: { t1: { "tab-1": { state: activity, at: 0 } } } } }),
      "engine.reportEvent": (event) => {
        events.push(event)
        activity = "idle"
        if (fail.lost && events.length === 1) throw new Error("daemon connection closed")
        return {}
      },
      "queue.setAside": ({ tabId, bringBack }) => {
        const ids = bringBack as string[] | undefined
        if (ids)
          queue = queue.map(({ aside, ...item }) => (aside && !ids.includes(item.id) ? { ...item, aside } : item))
        const items = ids ? [] : queue.filter((item) => item.tabId === tabId && !item.notice)
        queue = queue.map((item) => (items.includes(item) ? { ...item, aside: true } : item))
        return { items }
      },
      "task.rewindPlan": () => planned(),
      "task.checkpointList": () => checkpointList(),
      "task.rewind": ({ to, undo, includeHand, ask }) => {
        withHand = includeHand === true
        if (fail.rewind && !undo) throw new Error(fail.rewind)
        if (fail.lost) asks.push(ask)
        if (fail.lost && undoPoints.length > 0)
          return { target: { n: to }, undo: undoPoints[0], files: [], already: true }
        const n = 10 + saved.size
        whenWritten.push({ rewinds: row().rewinds, queue })
        saved.set(n, files)
        files = saved.get(to as number) ?? "lost"
        if (fail.lost && !undo) {
          undoPoints = [{ n, kind: "undo", at: new Date().toISOString() }]
          throw new Error("daemon connection closed")
        }
        return { target: { n: to }, undo: { n }, files: plan().files }
      },
    },
  })
})
afterEach(() => vi.unstubAllEnvs())

it("goes back to before a message, and undo and redo each bring both halves along", async () => {
  const before = state()
  activity = "running"
  queue = [
    { id: "q1", tabId: "tab-1", text: "third, waiting" },
    { id: "q2", tabId: "tab-1", text: "reply from a peer", notice: true },
    { id: "q3", tabId: "tab-2", text: "for another tab" },
  ]

  const back = await run("rewind", "--message", "u2", "--expect", "tok")
  const copy = back.sessionId as string
  expect(back).toMatchObject({ text: "second", queued: [{ id: "q1", text: "third, waiting" }] })
  expect(state()).toMatchObject({ files: "before second", engine: copy, alive: true })
  expect(row()).toMatchObject({
    sessionId: copy,
    spawned: true,
    rewinds: [{ text: "second", back: { sessionId: SID } }],
  })
  expect(readFileSync(join(folder, `${copy}.jsonl`), "utf8")).not.toContain("second")
  expect(queue.map((item) => [item.id, item.aside])).toEqual([
    ["q1", true],
    ["q2", undefined],
    ["q3", undefined],
  ])
  expect(host.asked).toEqual(["pty.kill"])
  expect(events).toEqual([{ kind: "turn-interrupted", taskId: "t1", tabId: "tab-1" }])

  const id = row().rewinds?.[0]?.id as string
  files = "written after going back"
  await run("rewind", "--undo", id, "--include-hand", "true")
  expect(withHand).toBe(true)
  expect(state()).toMatchObject({ files: before.files, engine: SID })
  expect(row()).toMatchObject({ sessionId: SID, rewinds: [{ id, undone: true, back: { sessionId: copy } }] })

  await run("rewind", "--undo", id)
  expect(withHand).toBe(false)
  expect(state()).toMatchObject({ files: "written after going back", engine: copy })
  expect(row().rewinds?.[0]?.undone).toBeUndefined()
})

it("going back, undo and redo each stop a running turn before anything moves, and say it was stopped", async () => {
  const stopped = { kind: "turn-interrupted", taskId: "t1", tabId: "tab-1" }
  const undo = () => ["--undo", row().rewinds?.[0]?.id as string]
  for (const [step, args] of [() => ["--message", "u2"], undo, undo].entries()) {
    activity = "running"
    whenWritten = []
    await run("rewind", ...args())
    expect(host.asked).toEqual(Array(step + 1).fill("pty.kill"))
    expect(events).toEqual(Array(step + 1).fill(stopped))
    expect(whenWritten).toHaveLength(1)
  }
})

it("going back to the first message starts an empty conversation, and undo returns to the old one", async () => {
  await run("rewind", "--message", "u1")
  expect(row().sessionId).toBeUndefined()
  expect(row().spawned).toBeUndefined()
  await run("rewind", "--undo", row().rewinds?.[0]?.id as string)
  expect(state()).toMatchObject({ files: "after second", engine: SID })
})

it.each([
  ["the files refuse", { rewind: "CHECKPOINT_REFUSED: a merge is in progress" }, "CHECKPOINT_REFUSED"],
  ["the computer is gone", { rewind: "CHECKPOINT_UNREACHABLE: lost" }, "CHECKPOINT_UNREACHABLE"],
  ["the files change under it", { rewind: "PLAN_CHANGED: a.ts was edited" }, "PLAN_CHANGED"],
  ["the shortened conversation does not open", { revive: 1 }, "REWIND_FAILED"],
])("puts files, conversation and waiting prompts back when %s", async (_, broken, code) => {
  const before = state()
  queue = [{ id: "q1", tabId: "tab-1", text: "third, waiting" }]
  fail = broken
  const err = await failure(run("rewind", "--message", "u2"))
  expect(err).toMatchObject({ code, message: expect.stringContaining("everything was put back as it was") })
  expect(state()).toEqual(before)
  expect(queue).toEqual([{ id: "q1", tabId: "tab-1", text: "third, waiting" }])
})

it("the tab is never shown as ended while its engine reopens, and is again once that failed", async () => {
  await run("rewind", "--message", "u2")
  expect(whileClosed).toEqual([{ alive: null, engineAlive: null }])
  expect(row().reopening).toBeUndefined()
  fail = { revive: 2 }
  await failure(run("rewind", "--undo", row().rewinds?.[0]?.id as string))
  expect(shownAs()).toEqual({ alive: false, engineAlive: false })
})

it("says what it could not put back", async () => {
  fail = { revive: 2 }
  const err = await failure(run("rewind", "--message", "u2"))
  expect(err.message).toContain("could not put back the session: engine is not installed")
  expect(state()).toMatchObject({ files: "after second", row: { sessionId: SID } })
})

it("asks again when the daemon went away while going back, and goes on to the conversation", async () => {
  fail = { lost: true }
  activity = "running"
  await run("rewind", "--message", "u2")
  expect(events.map(({ kind, source }) => kind ?? source)).toEqual(["turn-interrupted", "stop"])
  expect([asks.length, new Set(asks).size, typeof asks[0]]).toEqual([2, 1, "string"])
  expect(state()).toMatchObject({ files: "before second", alive: true })
  expect(row().sessionId).not.toBe(SID)
  expect(row().rewinds?.at(-1)?.back).toEqual({ sessionId: SID, files: 11 })
})

it("never says everything is back when some files are not", async () => {
  fail = {
    rewind: "CHECKPOINT_FAILED: disk full; some files could not be put back (disk full); checkpoint 7 holds all",
  }
  const { message } = await failure(run("rewind", "--message", "u2"))
  expect(message).toContain("could not put back the files")
  expect(message).not.toContain("everything was put back")
})

it("does not touch a session it cannot see, or the one it runs in", async () => {
  const before = state()
  host.listed = false
  expect((await failure(run("rewind", "--message", "u2"))).code).toBe("ENGINE_STILL_RUNNING")
  host.listed = true
  host.tree = null
  expect((await failure(run("rewind", "--message", "u2"))).code).toBe("ENGINE_STILL_RUNNING")
  host.tree = [7, process.pid]
  expect((await failure(run("rewind", "--message", "u2"))).message).toContain("cannot take itself back")
  expect(state()).toEqual(before)
  expect(host.asked).toEqual([])
})

it("both halves never quietly become the conversation alone when the files got out of reach", async () => {
  planned = () => {
    throw new Error("CHECKPOINT_REFUSED: a merge is in progress")
  }
  expect((await failure(run("rewind", "--message", "u2", "--expect", "tok"))).code).toBe("PLAN_CHANGED")
  expect(opened).toEqual([])
})

it("changes nothing when the session does not stop, or the files moved on since the preview", async () => {
  const before = state()
  host.immortal = true
  expect((await failure(run("rewind", "--message", "u2"))).code).toBe("ENGINE_STILL_RUNNING")
  host.immortal = false
  expect((await failure(run("rewind", "--message", "u2", "--expect", "old"))).code).toBe("PLAN_CHANGED")
  expect(state()).toEqual(before)
  expect(events).toEqual([])
})

it("files alone stop a running turn and reopen the same conversation", async () => {
  activity = "running"
  host.immortal = true
  const before = state()
  expect((await failure(run("rewind", "--message", "u2", "--only", "files"))).code).toBe("ENGINE_STILL_RUNNING")
  expect(state()).toEqual(before)

  host.immortal = false
  await run("rewind", "--message", "u2", "--only", "files")
  expect(state()).toMatchObject({ files: "before second", engine: SID, alive: true })
  expect(opened).toEqual([SID])
})

it("takes back one half alone", async () => {
  await run("rewind", "--message", "u2", "--only", "files")
  expect(state()).toMatchObject({ files: "before second", row: { sessionId: SID } })
  expect(opened).toEqual([])
  await run("rewind", "--undo", row().rewinds?.[0]?.id as string)
  expect(files).toBe("after second")

  await run("rewind", "--message", "u2", "--only", "conversation")
  expect(files).toBe("after second")
  expect(row().sessionId).not.toBe(SID)
})

function botWith(chain: readonly ChainSegment[]) {
  connector = "bot"
  const folder = botHome("yuzu")
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, "bot.json"), JSON.stringify({ id: "yuzu", name: "Yuzu", createdAt: "", taskId: "t1" }))
  updateThread("yuzu", threadKey("t1", "tab-1"), () => ({ chain, past: [] }))
}
const chain = () => readThread("yuzu", threadKey("t1", "tab-1"))?.chain.map((segment) => segment.sessionId)
const claude = { engine: "claude", protocol: "claude", sessionId: SID }

it("a bot's chat follows its conversation back and forth", async () => {
  botWith([{ ...claude, at: 0 }])
  const { sessionId } = await run("rewind", "--message", "u2")
  expect(chain()).toEqual([sessionId])
  await run("rewind", "--undo", row().rewinds?.[0]?.id as string)
  expect(chain()).toEqual([SID])
  fail = { revive: 1 }
  await failure(run("rewind", "--message", "u2"))
  expect(chain()).toEqual([SID])
})

it("a bot that came back to an engine keeps what the engines before it said", async () => {
  const cameBack = (n: number) =>
    botWith([
      { ...claude, at: 0 },
      { engine: "codex", protocol: "codex", sessionId: "elsewhere", at: Date.parse(at(n)) },
      { ...claude, at: Date.parse(at(n)) + 1 },
    ])
  const earlier = { conversation: { available: false, reason: "EARLIER_ENGINE" }, files: { available: true } }
  cameBack(4)
  expect(await run("rewind-preview", "--message", "u1")).toMatchObject(earlier)
  expect(await run("rewind-preview", "--message", "u2")).toMatchObject(earlier)
  cameBack(2)
  const { sessionId } = await run("rewind", "--message", "u2")
  expect(chain()).toEqual([SID, "elsewhere", sessionId])
})

it("the session's chat shows the conversation the tab is in, not the newest one in the folder", async () => {
  const shown = async () => {
    patchStateFile({ "terminalTabs.t1": daemon.tabs("t1") })
    const read = await invokeVerb("read-output", ["--task-id", "t1"], { client: daemon.client, runtime: runtime() })
    const { history } = read as { history?: { messages: { blocks: { text?: string }[] }[] } }
    return history?.messages.map((message) => message.blocks[0]?.text)
  }
  await run("rewind", "--message", "u2")
  const later = new Date(Date.now() + 60_000)
  utimesSync(join(folder, `${SID}.jsonl`), later, later)
  expect(await shown()).toEqual(["first", "one"])
  await run("rewind", "--message", "u1")
  expect(await shown()).toBeUndefined()
})

it("previews without touching anything", async () => {
  const before = state()
  const seen = readdirSync(folder)
  expect(await run("rewind-preview", "--message", "u2")).toMatchObject({
    text: "second",
    running: false,
    conversation: { available: true },
    files: { available: true, token: "tok", list: [{ path: "a.ts", reverts: true }] },
  })
  expect(await run("rewind-preview", "--message", "@1767225600000")).toMatchObject({
    conversation: { available: false, reason: "ENGINE_UNSUPPORTED" },
    files: { available: true },
  })
  expect(state()).toEqual(before)
  expect(readdirSync(folder)).toEqual(seen)
  expect((await failure(run("rewind-preview", "--message", "nope"))).code).toBe("MESSAGE_NOT_FOUND")
})

it("killed right after the files went back, the chat still has the way to undo it and the waiting prompt", async () => {
  queue = [{ id: "q1", tabId: "tab-1", text: "third, waiting" }]
  await run("rewind", "--message", "u2")
  const [then] = whenWritten
  expect(then?.queue).toEqual([{ id: "q1", tabId: "tab-1", text: "third, waiting", aside: true }])
  expect(then?.rewinds).toMatchObject([{ text: "second", pending: true, back: { sessionId: SID } }])

  const id = then?.rewinds?.[0]?.id as string
  await rowIs({ sessionId: SID, rewinds: then?.rewinds })
  undoPoints = [{ n: 11, kind: "undo", who: "t1::tab-1", at: new Date().toISOString() }]
  await run("rewind", "--undo", id)
  expect(state()).toMatchObject({ files: "after second", engine: SID })
  expect(row().rewinds).toMatchObject([{ id, undone: true }])
  expect(row().rewinds?.[0]?.pending).toBeUndefined()
  expect(leftSessions(row())).toEqual([])
})

it("killed before any file went back, its undo only clears the note", async () => {
  await run("rewind", "--message", "u2", "--only", "files")
  const rewinds = whenWritten[0]?.rewinds
  await rowIs({ rewinds })
  files = "after second"
  await run("rewind", "--undo", rewinds?.[0]?.id as string)
  expect(state()).toMatchObject({ files: "after second", row: { rewinds: [] } })
  expect(host.asked).toEqual([])
})

it("the preview says background commands stop only when it knows they run", async () => {
  for (const running of [true, false, "unknown"] as const) {
    background.running = running
    const seen = (await run("rewind-preview", "--message", "u2")) as { commands?: true }
    expect(seen.commands).toBe(running === true ? true : undefined)
  }
})

it.each([
  ["the files were written but not yet marked as gone back", () => ({ checkpoints: undoPoints }), "after second"],
  ["the undo points cannot be read", () => Promise.reject(new Error("git is busy")), "before second"],
] as const)("an interrupted rewind keeps its way back when %s", async (_when, list, after) => {
  await run("rewind", "--message", "u2", "--only", "files")
  const rewinds = whenWritten[0]?.rewinds
  await rowIs({ rewinds })
  undoPoints = [{ n: 11, kind: "undo", who: "t1::tab-1", at: new Date().toISOString() }]
  checkpointList = list
  await run("rewind", "--undo", rewinds?.[0]?.id as string).catch(() => {})
  expect(files).toBe(after)
  expect(row().rewinds).toHaveLength(1)
})

it.each(["undo", "redo"])("killed halfway through %s, the same button is still there and finishes it", async (step) => {
  await run("rewind", "--message", "u2")
  const id = row().rewinds?.[0]?.id as string
  if (step === "redo") await run("rewind", "--undo", id)
  const was = { files, row: row() }
  await run("rewind", "--undo", id)
  const done = files
  expect(whenWritten.at(-1)?.rewinds).toEqual(was.row.rewinds)

  await rowIs({ sessionId: was.row.sessionId, rewinds: was.row.rewinds })
  files = was.files
  await run("rewind", "--undo", id)
  expect(files).toBe(done)
  expect(row().rewinds?.[0]?.undone).toBe(step === "undo" ? true : undefined)
})
