import { afterEach, beforeEach, expect, test } from "bun:test"
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { readThread, threadKey, updateThread } from "@sma1lboy/rove-core/bots/chat-chain.ts"
import { editChats } from "@sma1lboy/rove-core/bots/home/chats.ts"
import { alignBots } from "@sma1lboy/rove-core/bots/home/running-engine.ts"
import { botHome, createBot, getBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import { encodeCwd } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history.ts"
import { headlessLivePath } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { patchStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { terminalTabsKey } from "@sma1lboy/rove-core/state/tabs-persistence.ts"
import { switchDeps, switchSettled } from "../src/ops/bots/bot-engine-switch.ts"
import { sessionDeps, sessionOps } from "../src/ops/bots/bot-session-ops.ts"
import { chatDeps, chatOps } from "../src/ops/bots/chat.ts"
import { fakeApi } from "./task-ops-harness.ts"

const S1 = "11111111-1111-4111-8111-111111111111"
const S2 = "22222222-2222-4222-8222-222222222222"
const S3 = "33333333-3333-4333-8333-333333333333"
const saved = { ...switchDeps }
const savedClaude = chatDeps.claude
const savedMagpie = sessionDeps.magpie
const env = { home: process.env.ROVE_HOME_DIR, claude: process.env.CLAUDE_CONFIG_DIR, user: process.env.HOME }
let home = ""
let signals: string[] = []
let alive = new Set<number>()

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-switch-"))
  process.env.ROVE_HOME_DIR = home
  process.env.CLAUDE_CONFIG_DIR = join(home, "claude")
  process.env.HOME = join(home, "user")
  signals = []
  alive = new Set()
  Object.assign(switchDeps, {
    sleep: async () => {},
    alive: (pid: number) => alive.has(pid),
    signal: (pid: number, sig: string) => {
      signals.push(sig)
      if (sig === "SIGKILL") alive.delete(pid)
    },
    confirm: async () => {},
  })
  chatDeps.claude = async () => "/usr/bin/claude"
  createBot({ name: "Cody", engine: "claude" })
  updateBot("cody", { taskId: "T-BOT" })
  tab(S1)
  claudeFile(S1, [{ type: "user", message: { role: "user", content: "plan the offsite" } }])
})

afterEach(() => {
  Object.assign(switchDeps, saved)
  chatDeps.claude = savedClaude
  sessionDeps.magpie = savedMagpie
  for (const [k, v] of [
    ["ROVE_HOME_DIR", env.home],
    ["CLAUDE_CONFIG_DIR", env.claude],
    ["HOME", env.user],
  ] as const) {
    if (v === undefined) Reflect.deleteProperty(process.env, k)
    else process.env[k] = v
  }
  rmSync(home, { recursive: true, force: true })
})

function tab(sessionId?: string) {
  patchStateFile({
    [terminalTabsKey("T-BOT")]: {
      tabs: [{ id: "tab-1", kind: "engine", title: null, ...(sessionId ? { sessionId } : {}) }],
      active: "tab-1",
    },
  })
}

function live(state: Record<string, unknown>, pid = process.pid) {
  mkdirSync(join(home, ".rove", "headless-live"), { recursive: true })
  writeFileSync(headlessLivePath("T-BOT", "tab-1"), JSON.stringify({ pid, engine: "claude", ...state }))
  alive.add(pid)
}

function rig(replies: Record<string, unknown> = {}) {
  const { api, calls, tabs } = fakeApi({
    "task.list": () => ({ tasks: [{ id: "T-BOT", vendor: "claude" }] }),
    ...replies,
  })
  const op = (name: string, args: Record<string, unknown>) =>
    (chatOps[name] ?? sessionOps[name])?.run({ taskId: "T-BOT", tabId: "tab-1", ...args }, { api })
  const patches = () =>
    calls.flatMap((c) =>
      "rpc" in c && c.rpc === "tabs.apply"
        ? (c.payload as { ops: { op: string; set: Record<string, unknown>; unset: string[] }[] }).ops.filter(
            (o) => o.op === "patch",
          )
        : [],
    )
  return { op, calls, patches, tabs: () => tabs("T-BOT") }
}

const key = threadKey("T-BOT", "tab-1")

test("a working bot, a hidden check-in and an open question all refuse a switch and change nothing", async () => {
  for (const state of [
    { working: true },
    { working: false, checkin: true },
    { working: false, ask: { question: "?" } },
  ]) {
    live(state)
    const { op, calls } = rig()
    await expect(op("bots.setEngine", { engine: "codex" })).rejects.toMatchObject({ code: "BUSY" })
    expect(getBot("cody")?.engine).toBe("claude")
    expect(calls).toEqual([])
    expect(signals).toEqual([])
  }
})

test("after Stop a hung engine that never ends its turn is killed and the switch goes ahead", async () => {
  live({ working: true, checkin: true, stopped: true })
  const { op } = rig()
  await op("bots.setEngine", { engine: "codex" })
  expect(signals).toEqual(["SIGTERM", "SIGKILL"])
  expect(getBot("cody")?.engine).toBe("codex")
})

test("a switch starts the new engine on the model and effort picked with it", async () => {
  const { op } = rig()
  await expect(op("bots.setEngine", { engine: "codex", effort: "not-a-level" })).rejects.toThrow()
  expect(getBot("cody")?.engine).toBe("claude")
  await op("bots.setEngine", { engine: "codex", model: "gpt-6-astra", effort: "high" })
  expect(getBot("cody")).toMatchObject({ engine: "codex", model: "gpt-6-astra", effort: "high" })
  tab(S2)
  await rig().op("bots.setEngine", { engine: "claude" })
  expect(getBot("cody")).not.toHaveProperty("effort")
})

test("a live file left by a process that is gone doesn't block a switch", async () => {
  live({ working: true }, 2 ** 22 + 7)
  await rig().op("bots.setEngine", { engine: "codex" })
  expect(getBot("cody")?.engine).toBe("codex")
})

test("switching keeps one chat: the old session is a segment, nothing is sent, and going back resumes it", async () => {
  const { op, calls, patches } = rig()
  await op("bots.setEngine", { engine: "codex" })
  expect(patches()[0]?.unset).toContain("sessionId")
  expect(calls.some((c) => "verb" in c && c.verb === "send")).toBe(false)
  expect(readThread("cody", key)?.chain.map((s) => [s.engine, s.sessionId])).toEqual([
    ["claude", S1],
    ["codex", null],
  ])
  expect(readThread("cody", key)?.pending).toMatchObject({ from: "claude", resumed: false })

  tab(S2)
  const back = rig()
  expect(await back.op("bots.setEngine", { engine: "claude" })).toEqual({ resumed: true })
  expect(back.patches()[0]?.set).toMatchObject({ sessionId: S1, spawned: true })
  expect(readThread("cody", key)?.chain.map((s) => [s.engine, s.sessionId])).toEqual([
    ["claude", S1],
    ["codex", S2],
    ["claude", S1],
  ])
  expect(readThread("cody", key)?.pending).toMatchObject({ covers: [1], resumed: true })
})

test("a Claude session isn't resumed from Magpie's list, nor a Magpie one as Claude", async () => {
  writeFileSync(join(botHome("cody"), "magpie-sessions.json"), JSON.stringify([S1]))
  const { op, patches } = rig()
  await op("bots.setEngine", { engine: "codex" })
  tab(S2)
  const back = rig()
  expect(await back.op("bots.setEngine", { engine: "claude" })).toEqual({ resumed: false })
  expect(back.patches()[0]?.unset).toContain("sessionId")
  expect(patches()).toHaveLength(1)
})

test("a switch that fails to start puts the old engine, session and record back", async () => {
  let tries = 0
  switchDeps.confirm = async () => {
    if (++tries === 1) throw new Error("the engine did not start")
  }
  const { op, patches } = rig()
  await expect(op("bots.setEngine", { engine: "codex" })).rejects.toMatchObject({ code: "SWITCH_FAILED" })
  expect(getBot("cody")?.engine).toBe("claude")
  expect(patches().at(-1)?.set).toMatchObject({ sessionId: S1 })
  expect(readThread("cody", key)?.chain.map((s) => s.sessionId)).toEqual([S1])
  expect(readThread("cody", key)?.pending).toBeUndefined()
})

test("when putting it back fails too, the error says so and asks to retry", async () => {
  switchDeps.confirm = async () => {
    throw new Error("the engine did not start")
  }
  let revives = 0
  const { op } = rig({
    "tab-revive": () => {
      if (++revives > 1) throw new Error("pty host down")
      return {}
    },
  })
  const err = (await op("bots.setEngine", { engine: "codex" }).catch((e: unknown) => e)) as Error
  expect(err).toMatchObject({ code: "RESTORE_FAILED" })
  expect(String(err.message)).toContain("try again")
})

function claudeFile(sessionId: string, rows: Record<string, unknown>[], cwd = realpathSync(botHome("cody"))) {
  const dir = join(home, "claude", "projects", encodeCwd(realpathSync(botHome("cody"))))
  mkdirSync(dir, { recursive: true })
  const lines = rows.map((r) =>
    JSON.stringify({ sessionId, cwd, isSidechain: false, timestamp: "2026-01-01T00:00:00Z", ...r }),
  )
  appendFileSync(join(dir, `${sessionId}.jsonl`), `${lines.join("\n")}\n`)
}

function host(reports: readonly (string | null)[]) {
  let n = 0
  return () => {
    const sid = reports[Math.min(n++, reports.length - 1)]
    if (sid === null) live({ working: false }, 2 ** 22 + 7)
    else live({ working: false, sessionId: sid })
    return {}
  }
}

test("going back resumes only when the engine reports that very session, else the old chat comes back", async () => {
  switchDeps.confirm = saved.confirm
  await rig({ "tab-revive": host([S2]) }).op("bots.setEngine", { engine: "codex" })
  tab(S2)
  live({ working: false, engine: "codex", sessionId: S2 })
  const back = rig({ "tab-revive": host(["99999999-9999-4999-8999-999999999999", S2]) })
  const err = (await back.op("bots.setEngine", { engine: "claude" }).catch((e: unknown) => e)) as Error
  expect(err).toMatchObject({ code: "SWITCH_FAILED" })
  expect(String(err.message)).toContain("opened another conversation")
  expect(getBot("cody")?.engine).toBe("codex")
  expect(back.patches().at(-1)?.set).toMatchObject({ sessionId: S2 })
  expect(readThread("cody", key)?.chain.at(-1)?.engine).toBe("codex")
})

test("an engine that exits at once fails the switch, and a restore that doesn't come back says so", async () => {
  switchDeps.confirm = saved.confirm
  const exits = rig({ "tab-revive": host([null, S1]) })
  await expect(exits.op("bots.setEngine", { engine: "codex" })).rejects.toMatchObject({ code: "SWITCH_FAILED" })
  expect(getBot("cody")?.engine).toBe("claude")
  const both = rig({ "tab-revive": host([null, null]) })
  const err = (await both.op("bots.setEngine", { engine: "codex" }).catch((e: unknown) => e)) as Error
  expect(err).toMatchObject({ code: "RESTORE_FAILED" })
  expect(String(err.message)).toContain("did not start")
})

const RUNNING = { "get-task": { tabs: [{ id: "tab-1", alive: true, engineAlive: true }] } }

test("a new engine that takes a minute to start is waited for, and a message sent meanwhile waits too", async () => {
  switchDeps.confirm = saved.confirm
  let slept = 0
  const { op } = rig({
    "tab-revive": () => {
      live({ starting: true, working: false })
      return {}
    },
  })
  const order: string[] = []
  switchDeps.sleep = async (ms) => {
    if (slept === 0) void switchSettled("T-BOT", "tab-1")?.then(() => order.push("message"))
    slept += ms
    if (slept >= 60_000 && order.length === 0) {
      order.push("started")
      live({ working: false, engine: "codex", sessionId: S2 })
    }
  }
  expect(await op("bots.setEngine", { engine: "codex" })).toEqual({ resumed: false })
  expect(order).toEqual(["started", "message"])
  expect(getBot("cody")?.engine).toBe("codex")
  expect(signals).toEqual([])
})

test("a tab still counted as running right after its engine stopped is reopened again", async () => {
  let asked = 0
  const { op } = rig({ "tab-revive": () => ({ revived: ++asked === 3 }) })
  await op("bots.setEngine", { engine: "codex" })
  expect(asked).toBe(3)
})

test("an engine that dies while starting is confirmed gone before the old one comes back", async () => {
  switchDeps.confirm = saved.confirm
  let launched = 0
  const { op } = rig({
    "tab-revive": () => {
      if (++launched === 1) live({ starting: true, working: false })
      else live({ working: false, sessionId: S1 })
      return {}
    },
  })
  switchDeps.sleep = async () => {
    if (launched === 1) live({ starting: true, working: false }, 2 ** 22 + 7)
  }
  await expect(op("bots.setEngine", { engine: "codex" })).rejects.toMatchObject({ code: "SWITCH_FAILED" })
  expect(getBot("cody")?.engine).toBe("claude")

  const stuck = rig({
    ...RUNNING,
    "tab-revive": () => {
      throw new Error("no answer")
    },
  })
  switchDeps.sleep = async () => {}
  rmSync(headlessLivePath("T-BOT", "tab-1"))
  await expect(stuck.op("bots.setEngine", { engine: "codex" })).rejects.toMatchObject({ code: "RESTORE_FAILED" })
})

test("records left on another engine follow the one that is running, and both conversations stay", async () => {
  live({ working: false, engine: "codex", sessionId: S2 })
  const { api, tabs } = fakeApi({ "task.list": () => ({ tasks: [{ id: "T-BOT", vendor: "claude" }] }) })
  await alignBots({ request: api.rpc.bind(api) as never })
  expect(tabs("T-BOT")?.tabs[0]).toMatchObject({ sessionId: S2, spawned: true })
  expect(getBot("cody")?.engine).toBe("codex")
  const chain = readThread("cody", key)?.chain
  expect(chain?.map((s) => [s.engine, s.sessionId])).toEqual([
    ["claude", S1],
    ["codex", S2],
  ])
  expect(chain?.[0]?.to).toBeDefined()
})

test("a session whose transcript is gone isn't resumed: going back starts fresh, a manual resume is refused untouched", async () => {
  const { op } = rig()
  await op("bots.setEngine", { engine: "codex" })
  tab(S2)
  rmSync(join(home, "claude"), { recursive: true, force: true })
  expect(await rig().op("bots.setEngine", { engine: "claude" })).toEqual({ resumed: false })
  const manual = rig()
  await expect(manual.op("bots.resumeSession", { sessionId: S1 })).rejects.toMatchObject({ code: "NOT_FOUND" })
  expect(manual.patches()).toEqual([])
})

test("earlier conversations list only this bot's own, read the end, and block what can't be resumed safely", async () => {
  claudeFile(S1, [
    { type: "summary", cwd: undefined },
    { type: "user", message: { role: "user", content: "plan the offsite" } },
    {
      type: "assistant",
      message: { role: "assistant", content: "**booked** the\n- [hall](https://example.com/h_1) for 2 * 3 days" },
    },
  ])
  claudeFile(S2, [{ type: "user", message: { role: "user", content: "someone else's" } }], "/elsewhere")
  claudeFile(S3, [{ type: "user", message: { role: "user", content: "on magpie" } }])
  writeFileSync(join(botHome("cody"), "magpie-sessions.json"), JSON.stringify([S3]))
  sessionDeps.magpie = async () => ({ ready: true, models: [{ id: "other-model" }] }) as never
  tab(undefined)

  const { sessions } = (await rig().op("bots.sessions", {})) as {
    sessions: { sessionId: string; engine: string; said: string; blocked?: string }[]
  }
  const by = Object.fromEntries(sessions.map((s) => [s.sessionId, s]))
  expect(Object.keys(by).sort()).toEqual([S1, S3].sort())
  expect(by[S1]).toMatchObject({ engine: "claude", said: "booked the hall for 2 * 3 days" })
  expect(by[S1]?.blocked).toBeUndefined()
  expect(by[S3]).toMatchObject({ engine: "rove.magpie", blocked: "model" })

  rmSync(join(botHome("cody"), "magpie-sessions.json"))
  writeFileSync(join(botHome("cody"), "magpie-sessions.json"), "not json")
  const again = (await rig().op("bots.sessions", {})) as { sessions: { blocked?: string }[] }
  expect(again.sessions.every((s) => s.blocked === "ambiguous")).toBe(true)
  await expect(rig().op("bots.resumeSession", { sessionId: S1 })).rejects.toMatchObject({ code: "BAD_ARGS" })
  await expect(rig().op("bots.resumeSession", { sessionId: S2 })).rejects.toMatchObject({ code: "NOT_FOUND" })
})

test("a session open in another of the bot's conversations is neither listed nor resumed", async () => {
  claudeFile(S2, [{ type: "user", message: { role: "user", content: "the side topic" } }])
  editChats("cody", () => [{ taskId: "T-SIDE", engine: "claude" }])
  patchStateFile({
    [terminalTabsKey("T-SIDE")]: {
      tabs: [{ id: "tab-1", kind: "engine", title: null, sessionId: S2 }],
      active: "tab-1",
    },
  })
  const listed = async (taskId: string) =>
    ((await rig().op("bots.sessions", { taskId })) as { sessions: { sessionId: string }[] }).sessions.map(
      (s) => s.sessionId,
    )
  expect(await listed("T-BOT")).toEqual([S1])
  expect(await listed("T-SIDE")).toEqual([S2])
  await expect(rig().op("bots.resumeSession", { sessionId: S2 })).rejects.toMatchObject({ code: "NOT_FOUND" })
})

test("a Magpie session's recorded route that is gone stays blocked, even if its transcript names a model on offer", async () => {
  const S4 = "44444444-4444-4444-8444-444444444444"
  const S5 = "55555555-5555-4555-8555-555555555555"
  const said = (sid: string) =>
    claudeFile(sid, [
      { type: "user", message: { role: "user", content: "hello" } },
      { type: "assistant", message: { role: "assistant", model: "other-model", content: "hi" } },
    ])
  said(S4)
  said(S5)
  writeFileSync(join(botHome("cody"), "magpie-sessions.json"), JSON.stringify([S4, S5]))
  updateThread("cody", key, () => ({
    chain: [{ engine: "claude", protocol: "claude", sessionId: S1, at: 1 }],
    past: [[{ engine: "rove.magpie", protocol: "claude", sessionId: S4, model: "gone-model", at: 1 }]],
  }))
  sessionDeps.magpie = async () => ({ ready: true, models: [{ id: "other-model" }] }) as never
  const { sessions } = (await rig().op("bots.sessions", {})) as {
    sessions: { sessionId: string; model?: string; blocked?: string }[]
  }
  const by = Object.fromEntries(sessions.map((s) => [s.sessionId, s]))
  expect(by[S4]).toMatchObject({ blocked: "model" })
  expect(by[S4]?.model).toBeUndefined()
  expect(by[S5]).toMatchObject({ model: "other-model" })
  expect(by[S5]?.blocked).toBeUndefined()
})

test("an Antigravity conversation is listed with its own last line, read through its windowed reader", async () => {
  const id = "f00dbabe0000000000000000000000bb"
  const agy = join(home, "user", ".gemini", "antigravity-cli")
  const log = join(agy, "brain", id, ".system_generated", "logs")
  mkdirSync(log, { recursive: true })
  mkdirSync(join(agy, "cache"), { recursive: true })
  const step = (type: string, content: string) => JSON.stringify({ type, created_at: "2026-01-02T00:00:00Z", content })
  writeFileSync(
    join(log, "transcript.jsonl"),
    `${step("USER_INPUT", "<USER_REQUEST>\nsort the photos\n</USER_REQUEST>")}\n${step("PLANNER_RESPONSE", "sorted by date")}\n`,
  )
  writeFileSync(
    join(agy, "cache", "conversation_metadata.json"),
    JSON.stringify({
      conversations: {
        [id]: {
          summary: { UpdatedAt: "2026-01-02T00:00:00Z", WorkspaceURIs: [`file://${realpathSync(botHome("cody"))}`] },
        },
      },
    }),
  )
  const { sessions } = (await rig().op("bots.sessions", {})) as {
    sessions: { sessionId: string; engine: string; said: string; blocked?: string }[]
  }
  expect(sessions.find((s) => s.sessionId === id)).toMatchObject({ engine: "antigravity", said: "sorted by date" })
})

test("resuming an earlier conversation runs it natively and keeps the one being left", async () => {
  claudeFile(S2, [{ type: "user", message: { role: "user", content: "old thread" } }])
  const { op, patches } = rig()
  expect(await op("bots.resumeSession", { sessionId: S2 })).toEqual({ resumed: true })
  expect(patches()[0]?.set).toMatchObject({ sessionId: S2, spawned: true })
  const thread = readThread("cody", key)
  expect(thread?.chain.map((s) => s.sessionId)).toEqual([S2])
  expect(thread?.past.map((c) => c.map((s) => s.sessionId))).toEqual([[S1]])
  expect(thread?.pending).toBeUndefined()
})

test("a bot whose engine never started resumes an earlier conversation on the first click", async () => {
  patchStateFile({ [terminalTabsKey("T-BOT")]: undefined })
  claudeFile(S2, [{ type: "user", message: { role: "user", content: "old thread" } }])
  const { op, tabs } = rig()
  const row = () => tabs()?.tabs.find((t) => t.id === "tab-1")
  switchDeps.confirm = async (_task, _tab, expected) => {
    if (expected && !(row()?.sessionId === expected && row()?.spawned === true))
      throw new Error(`the engine opened another conversation instead of resuming ${expected}`)
  }
  expect(await op("bots.resumeSession", { sessionId: S2 })).toEqual({ resumed: true })
  expect(row()).toMatchObject({ kind: "engine", sessionId: S2, spawned: true })
  expect(readThread("cody", key)?.chain.map((s) => s.sessionId)).toEqual([S2])
})

test("a tab update the daemon drops fails the switch and puts the old engine back", async () => {
  claudeFile(S2, [{ type: "user", message: { role: "user", content: "old thread" } }])
  const { op } = rig({ "tabs.apply": { state: { tabs: [], nextOrdinal: 1 } } })
  await expect(op("bots.resumeSession", { sessionId: S2 })).rejects.toMatchObject({ code: "RESTORE_FAILED" })
  expect(getBot("cody")?.engine).toBe("claude")
})

test("on a 200 MB transcript the list, the handoff and a chat page each read a bounded window", async () => {
  const { truncateSync } = await import("node:fs")
  const { protocolEntry } = await import("@sma1lboy/rove-core/engine/core/registry.ts")
  const { buildChainHandoff } = await import("@sma1lboy/rove-core/bots/chat-handoff.ts")
  const { readTaskOutput } = await import("@sma1lboy/rove-api/cli/api/tabs/read-output.ts")
  const dir = join(home, "claude", "projects", encodeCwd(realpathSync(botHome("cody"))))
  const big = join(dir, `${S1}.jsonl`)
  truncateSync(big, 200 * 1024 * 1024)
  appendFileSync(big, "\n")
  claudeFile(S1, [
    { type: "user", message: { role: "user", content: "the last request" } },
    { type: "assistant", message: { role: "assistant", content: "the last answer" } },
  ])
  const history = protocolEntry("claude").history
  const real = history.readHistoryWindow?.bind(history)
  let bytes = 0
  let whole = 0
  const over: string[] = []
  history.readHistoryWindow = async (id, range) => {
    const got = await (real as NonNullable<typeof real>)(id, range)
    bytes += got.bytesRead ?? 0
    if (range.readBudget === undefined || (got.bytesRead ?? 0) > range.readBudget + 256 * 1024)
      over.push(`${got.bytesRead} B against a budget of ${range.readBudget}`)
    return got
  }
  const wholeRead = history.readHistory.bind(history)
  history.readHistory = async (...a) => {
    whole++
    return wholeRead(...a)
  }
  try {
    const measure = async (run: () => Promise<unknown>) => {
      bytes = 0
      await run()
      return bytes
    }
    const list = await measure(() => rig().op("bots.sessions", {}))
    const size = (await import("node:fs")).statSync(big).size
    const chain = {
      chain: [
        { engine: "claude", protocol: "claude", sessionId: S1, at: 1, to: { id: size, line: size } },
        { engine: "codex", protocol: "codex", sessionId: null, at: 2 },
      ],
      past: [],
      pending: { id: "p", from: "claude", covers: [0], resumed: false },
    }
    let text = ""
    const handoff = await measure(async () => {
      text = (await buildChainHandoff(chain, botHome("cody"))) ?? ""
    })
    const page = await measure(() =>
      readTaskOutput(
        { taskId: "T-BOT", worktree: botHome("cody"), source: "auto", tab: "tab-1", limit: 50 },
        { history, tabHistory: () => ({ reader: history, sessionId: S1 }), peekTerminal: async () => null },
      ),
    )
    console.log(`200 MB transcript (${size} bytes): list window ${list} B, handoff ${handoff} B, first page ${page} B`)
    expect(text).toContain("the last request")
    expect(whole).toBe(0)
    expect(over).toEqual([])
    for (const n of [list, handoff, page]) expect(n).toBeLessThanOrEqual(8 * 1024 * 1024)
  } finally {
    history.readHistoryWindow = real
    history.readHistory = wholeRead
  }
})
