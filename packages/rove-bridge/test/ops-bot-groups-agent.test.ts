import { afterEach, beforeEach, expect, setDefaultTimeout, spyOn, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as wait } from "node:timers/promises"
import { writeBotFile } from "@sma1lboy/rove-core/bots/bot-files.ts"
import { memberDeps } from "@sma1lboy/rove-core/bots/group-member.ts"
import { groupRunsDir } from "@sma1lboy/rove-core/bots/group-run-record.ts"
import { wakeMember } from "@sma1lboy/rove-core/bots/group-session.ts"
import { GROUP_REPLY_MS } from "@sma1lboy/rove-core/bots/group-store.ts"
import { type BotGroup, GROUP_TURN_MS, type GroupThread, groupBusy } from "@sma1lboy/rove-core/bots/group.ts"
import { botHome, createBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import { verifiedSelfSession } from "@sma1lboy/rove-core/client/dispatch-provenance.ts"
import { groupDeps, groupOps } from "../src/ops/bots/bot-groups.ts"
import type { BridgeApi } from "../src/ops/types.ts"
import { fakeApi } from "./task-ops-harness.ts"

setDefaultTimeout(30_000)

const FAKE = join(import.meta.dir, "fixtures", "fake-group-engine.cjs")
const env = {
  home: process.env.ROVE_HOME_DIR,
  log: process.env.FAKE_LOG,
  tool: process.env.FAKE_TOOL,
  two: process.env.FAKE_TWO,
  silent: process.env.FAKE_SILENT_DENY,
}
const saved = { ...memberDeps }
const budget = groupDeps.budget
const members = ["scout", "writer"].map((id) => ({ id, taskId: `T-${id}` }))
const api: BridgeApi = {
  ...fakeApi().api,
  async rpc(name, payload) {
    if (name !== "task.get") throw new Error(name)
    return { task: { id: (payload as { taskId: string }).taskId, connector: "bot" } } as never
  },
}
let log = ""

beforeEach(() => {
  groupDeps.wake = undefined
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-bot-agent-"))
  log = join(process.env.ROVE_HOME_DIR, "fake.log")
  writeFileSync(log, "")
  process.env.FAKE_LOG = log
  Reflect.deleteProperty(process.env, "FAKE_TOOL")
  Reflect.deleteProperty(process.env, "FAKE_TWO")
  Reflect.deleteProperty(process.env, "FAKE_SILENT_DENY")
  memberDeps.command = () => ["node", FAKE]
  for (const { id, taskId } of members) {
    createBot({ id, name: id === "scout" ? "Scout" : "Writer", soul: `role-${id}` })
    updateBot(id, { taskId })
    writeBotFile(id, "MEMORY.md", "remembered")
  }
})

afterEach(async () => {
  groupDeps.wake = wakeMember
  const { groups } = await run<{ groups: BotGroup[] }>("groups", {})
  for (const group of groups) {
    const turn = (await read(group.id)).turn
    if (!turn || !groupBusy(turn)) continue
    await run("groupStop", { id: group.id, seq: turn.seq })
    await until(async () => {
      const t = (await read(group.id)).turn
      return !t || !groupBusy(t)
    })
  }
  Object.assign(memberDeps, saved)
  groupDeps.budget = budget
  rmSync(process.env.ROVE_HOME_DIR ?? "", { recursive: true, force: true })
  for (const [k, v] of [
    ["ROVE_HOME_DIR", env.home],
    ["FAKE_LOG", env.log],
    ["FAKE_TOOL", env.tool],
    ["FAKE_TWO", env.two],
    ["FAKE_SILENT_DENY", env.silent],
  ] as const) {
    if (v === undefined) Reflect.deleteProperty(process.env, k)
    else process.env[k] = v
  }
})

const run = <T>(op: string, args: Record<string, unknown>) => groupOps[`bots.${op}`].run(args, { api }) as Promise<T>
const read = (id: string) => run<GroupThread>("groupRead", { id })
const rows = () =>
  readFileSync(log, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, unknown>)
const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function until<T>(get: () => Promise<T | undefined> | T | undefined, ms = 10_000): Promise<T> {
  for (const end = performance.now() + ms; performance.now() < end; await wait(20)) {
    const got = await get()
    if (got) return got
  }
  throw new Error("condition not met")
}

async function asked(group: BotGroup) {
  await run("groupSend", { id: group.id, updated: group.updated, text: "@Scout run the probe" })
  return until(async () => {
    const turn = (await read(group.id)).turn
    const row = turn?.replies.find((r) => r.member.id === "scout" && r.ask)
    return row && turn ? { turn, row } : undefined
  })
}

test("a group reply's question waits for the owner, binds to its group, message, bot and question, and only an offered answer goes through", async () => {
  const group = await run<BotGroup>("groupSave", { name: "Ops", members })
  const { turn, row } = await asked(group)
  expect(row.ask).toMatchObject({ id: "ask-1", title: "Run a command?" })
  const answer = (over: Record<string, unknown>) =>
    run("groupAnswer", { id: group.id, seq: turn.seq, member: "T-scout", askId: "ask-1", key: "allow", ...over })
  for (const wrong of [{ askId: "ask-0" }, { member: "T-writer" }, { seq: turn.seq + 1 }, { key: "always" }])
    await expect(answer(wrong)).rejects.toMatchObject({ code: "BAD_ARGS" })
  expect(rows().some((r) => r.answer)).toBe(false)
  expect(await answer({})).toEqual({ ok: true })
  await expect(answer({})).rejects.toMatchObject({ code: "BAD_ARGS" })
  const done = await until(async () => {
    const t = (await read(group.id)).turn
    return t && !groupBusy(t) ? t : undefined
  })
  expect(done.replies.find((r) => r.member.id === "scout")).toMatchObject({ state: "done", text: "answered allow" })
  expect(done.replies.some((r) => r.ask)).toBe(false)
  expect(rows().filter((r) => r.answer)).toEqual([{ answer: { id: "ask-1", key: "allow" } }])
})

test("while the owner has not answered, neither the reply's clock nor the message's runs out", async () => {
  memberDeps.replyMs = 1500
  groupDeps.budget = { ...budget, ms: 3000 }
  let now = Date.now()
  const clock = spyOn(Date, "now").mockImplementation(() => now)
  const timers = spyOn(globalThis, "setInterval")
  try {
    const group = await run<BotGroup>("groupSave", { name: "Ops", members })
    const { turn } = await asked(group)
    await until(async () =>
      (await read(group.id)).turn?.replies.some((r) => r.member.id === "writer" && r.state === "silent"),
    )
    now += GROUP_TURN_MS + GROUP_REPLY_MS + 1
    for (const [tick] of timers.mock.calls) (tick as () => void)()
    const still = (await read(group.id)).turn
    expect(groupBusy(still)).toBe(true)
    expect(still?.replies.find((r) => r.member.id === "scout")).toMatchObject({
      state: "pending",
      ask: { id: "ask-1" },
    })
    await run("groupAnswer", { id: group.id, seq: turn.seq, member: "T-scout", askId: "ask-1", key: "deny" })
    const done = await until(async () => {
      const t = (await read(group.id)).turn
      return t && !groupBusy(t) ? t : undefined
    })
    expect(done.replies.find((r) => r.member.id === "scout")).toMatchObject({ state: "done", text: "answered deny" })
  } finally {
    clock.mockRestore()
    timers.mockRestore()
  }
})

test("an engine that gives up after the owner declines is shown as declined, not as an engine error", async () => {
  process.env.FAKE_SILENT_DENY = "1"
  const group = await run<BotGroup>("groupSave", { name: "Ops", members })
  const { turn } = await asked(group)
  await run("groupAnswer", { id: group.id, seq: turn.seq, member: "T-scout", askId: "ask-1", key: "deny" })
  const done = await until(async () => {
    const t = (await read(group.id)).turn
    return t && !groupBusy(t) ? t : undefined
  })
  expect(done.replies.find((r) => r.member.id === "scout")).toMatchObject({ state: "failed", fault: "declined" })
})

test("a second question replaces the first only once that one is answered, and a late close of the first leaves it open", async () => {
  process.env.FAKE_TWO = "1"
  const group = await run<BotGroup>("groupSave", { name: "Ops", members })
  const { turn } = await asked(group)
  await run("groupAnswer", { id: group.id, seq: turn.seq, member: "T-scout", askId: "ask-1", key: "allow" })
  const second = await until(async () =>
    (await read(group.id)).turn?.replies.find((r) => r.member.id === "scout" && r.ask?.id === "ask-2"),
  )
  expect(second.state).toBe("pending")
  await expect(
    run("groupAnswer", { id: group.id, seq: turn.seq, member: "T-scout", askId: "ask-1", key: "allow" }),
  ).rejects.toMatchObject({ code: "BAD_ARGS" })
  await run("groupAnswer", { id: group.id, seq: turn.seq, member: "T-scout", askId: "ask-2", key: "deny" })
  const done = await until(async () => {
    const t = (await read(group.id)).turn
    return t && !groupBusy(t) ? t : undefined
  })
  expect(done.replies.find((r) => r.member.id === "scout")).toMatchObject({ state: "done", text: "answered deny" })
})

test("Stop while a reply waits for the owner ends its engine and every command the engine started", async () => {
  process.env.FAKE_TOOL = "1"
  const group = await run<BotGroup>("groupSave", { name: "Ops", members })
  const { turn } = await asked(group)
  const engine = rows().find((r) => r.mode === "reply")?.pid as number
  const tool = await until(() => rows().find((r) => r.tool)?.tool as number | undefined)
  expect(readdirSync(groupRunsDir())).toEqual([`${engine}.json`])
  await run("groupStop", { id: group.id, seq: turn.seq, member: "T-scout" })
  await until(() => !alive(engine) && !alive(tool))
  await until(() => !existsSync(join(groupRunsDir(), `${engine}.json`)))
  const done = await until(async () => {
    const t = (await read(group.id)).turn
    return t && !groupBusy(t) ? t : undefined
  })
  expect(done.replies.find((r) => r.member.id === "scout")?.state).toBe("stopped")
  await expect(
    run("groupAnswer", { id: group.id, seq: turn.seq, member: "T-scout", askId: "ask-1", key: "allow" }),
  ).rejects.toMatchObject({ code: "BAD_ARGS" })
})

test("each bot works in its own folder per group thread, told to read only its SOUL.md and MEMORY.md", async () => {
  const group = await run<BotGroup>("groupSave", { name: "Ops", members })
  const { turn } = await asked(group)
  await run("groupAnswer", { id: group.id, seq: turn.seq, member: "T-scout", askId: "ask-1", key: "deny" })
  await until(async () => {
    const t = (await read(group.id)).turn
    return t && !groupBusy(t) ? t : undefined
  })
  const reply = rows().find((r) => r.mode === "reply")
  const judge = rows().find((r) => r.mode === "judge")
  expect(reply?.cwd).toBe(join(process.env.ROVE_HOME_DIR ?? "", ".rove", "bot-groups", group.id, "scout", "main"))
  expect(String(judge?.cwd)).toContain(join(group.id, "writer"))
  const rules = readFileSync(join(String(reply?.cwd), "AGENTS.md"), "utf8")
  expect(rules).toContain(join(botHome("scout"), "SOUL.md"))
  expect(rules).toContain(join(botHome("scout"), "MEMORY.md"))
  expect(rules).toContain("role-scout")
  expect(rules).toContain("remembered")
  expect(rules).not.toContain("writer")
})

test("a rove api call is the bot's group reply only when that recorded run, with its own nonce, is its ancestor", async () => {
  mkdirSync(groupRunsDir(), { recursive: true })
  const record = { pid: 4100, nonce: "n-1", botId: "scout", botTaskId: "T-scout", groupId: "g-1", seq: 3 }
  writeFileSync(join(groupRunsDir(), "4100.json"), JSON.stringify(record))
  const probe = (args: string, parent = 4100) => ({
    sessions: async () => [],
    ps: async () => `4100 1 ${args}\n4200 ${parent} bun rove.ts api add\n`,
    pid: 4200,
  })
  const self = (p: ReturnType<typeof probe>) => verifiedSelfSession({}, p)
  expect(await self(probe("bun rove.ts _bot-group-reply claude  reply scout n-1"))).toEqual({
    taskId: "T-scout",
    tabId: "group",
    group: { id: "g-1", seq: 3, botId: "scout" },
  })
  expect(await self(probe("sleep 300"))).toBeNull()
  expect(await self(probe("bun rove.ts _bot-group-reply claude  reply scout n-1", 1))).toBeNull()
})
