import { afterEach, beforeEach, expect, test } from "bun:test"
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { setImmediate } from "node:timers/promises"
import type { BotGroup, GroupThread, GroupTurn } from "@sma1lboy/rove-core/bots/group.ts"
import { botsDir, createBot, getBot, readBotFile, updateBot, writeBotFile } from "@sma1lboy/rove-core/bots/store.ts"
import { groupDeps, groupOps } from "../src/ops/bot-groups.ts"
import type { BridgeApi } from "../src/ops/types.ts"
import { fakeApi } from "./task-ops-harness.ts"

const home = process.env.ROVE_HOME_DIR
const original = groupDeps.run
const members = ["scout", "writer", "desk"].map((id) => ({ id, taskId: `T-${id}` }))
const names = ["Scout", "Writer", "编辑"]
const hidden = new Set<string>()
const prompts: { id: string; input: string }[] = []
const api: BridgeApi = {
  ...fakeApi().api,
  async rpc(name, payload) {
    if (name !== "task.get") throw new Error(name)
    const id = (payload as { taskId: string }).taskId
    return { task: { id, connector: "bot", archived: hidden.has(id) } } as never
  },
}

beforeEach(() => {
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-bot-group-"))
  for (const [i, { id, taskId }] of members.entries()) {
    createBot({ id, name: names[i], soul: `role-${id}` })
    updateBot(id, { taskId })
    writeBotFile(id, "MEMORY.md", "private-note")
  }
  hidden.clear()
  prompts.length = 0
  groupDeps.run = async (_, bot, input) => {
    prompts.push({ id: bot.id, input })
    return `result from ${bot.id} @Scout`
  }
})

afterEach(() => {
  groupDeps.run = original
  const fixture = process.env.ROVE_HOME_DIR
  if (fixture?.startsWith(join(tmpdir(), "rove-bot-group-"))) rmSync(fixture, { recursive: true, force: true })
  if (home === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = home
})

function run<T>(op: string, args: Record<string, unknown>) {
  return groupOps[`bots.${op}`].run(args, { api }) as Promise<T>
}

const create = () => run<BotGroup>("groupSave", { name: "Brief", members })
const read = (id: string) => run<GroupThread>("groupRead", { id })

async function send({ id, updated }: BotGroup, text: string) {
  await run("groupSend", { id, updated, text })
  await setImmediate()
  return read(id)
}

test("one owner post addresses selected bots once in order, sharing only this group's work", async () => {
  const group = await create()
  const first = await send(group, "@writer draft @编辑，review @Writer")
  expect(prompts.map((p) => p.id)).toEqual(["writer", "desk"])
  expect(prompts[1].input).toContain("result from writer")
  expect(prompts[1].input).toContain("role-desk")
  expect(prompts[1].input).not.toContain("role-writer")
  expect(prompts[1].input).not.toContain("private-note")
  expect(first.turn?.replies.map((r) => r.member.name)).toEqual(["Writer", "编辑"])
  const second = await send(first.group, "Send a draft about @sma1lboy/rove to a@example.com")
  expect(prompts[2].id).toBe("scout")
  expect(prompts[2].input).toContain("result from desk")
  const other = await create()
  await send(other, "new topic")
  expect(prompts[3].input).not.toContain("result from desk")
  expect(await read(group.id)).toEqual(second)
  const history = await run<{ turns: GroupTurn[] }>("groupHistory", { id: group.id, before: 2 })
  expect(first.turn).toEqual(history.turns[0])
  expect(JSON.stringify(await run("groups", {}))).not.toContain("result from")
})

test("unknown mentions, non-members, duplicate members and forged bot/session pairs cannot start work", async () => {
  for (const chosen of [
    members.slice(0, 1),
    [members[0], members[0]],
    [members[0], { id: "writer", taskId: "T-desk" }],
  ]) {
    await expect(run("groupSave", { name: "Invalid", members: chosen })).rejects.toThrow()
  }
  const group = await create()
  await expect(send(group, "@Scout and @unknown")).rejects.toThrow()
  await expect(send(group, "x".repeat(12001))).rejects.toThrow()
  await expect(read("../bots")).rejects.toThrow()
  expect((await read(group.id)).turn).toBeNull()
  expect(prompts).toHaveLength(0)
})

test("picking a duplicate name or a member called everyone still routes to one bot", async () => {
  updateBot("writer", { name: "Scout" })
  updateBot("desk", { name: "Everyone" })
  const group = await create()
  const first = await send(group, "@Scout-2 write")
  await send(first.group, "@Everyone-2 edit")
  expect(prompts.map((p) => p.id)).toEqual(["writer", "desk"])
})

test("a hidden member and a failed engine do not block later replies or leak raw errors", async () => {
  const group = await create()
  hidden.add("T-writer")
  groupDeps.run = async (_, bot) => {
    if (bot.id === "scout") throw new Error("private error")
    return bot.name
  }
  const { turn } = await send(group, "@everyone @writer status")
  expect(turn?.replies.map((r) => r.state)).toEqual(["failed", "unavailable", "done"])
  expect(JSON.stringify(turn)).not.toContain("private error")
})

test("a pending turn excludes competing sends and edits, and a stale client cannot repeat it", async () => {
  const group = await create()
  const blocked = Promise.withResolvers<string>()
  groupDeps.run = () => blocked.promise
  const first = await send(group, "hello")
  expect(first.turn?.replies[0].state).toBe("pending")
  await expect(send(first.group, "second")).rejects.toThrow()
  await expect(run("groupSave", { ...first.group, name: "Other" })).rejects.toThrow()
  blocked.resolve("ready")
  await setImmediate()
  await expect(send(group, "hello")).rejects.toThrow()
  const changed = await run<BotGroup>("groupSave", { ...first.group, name: "Other", members: members.slice(1) })
  expect(changed.members.map((m) => m.id)).toEqual(["writer", "desk"])
  await expect(send(changed, "@Scout")).rejects.toThrow()
  expect((await read(group.id)).turn?.replies[0].text).toBe("ready")
})

test("the thread pages back, and old turns fall out of the engine prompt", async () => {
  let group = await create()
  for (let i = 0; i < 10; i++) group = (await send(group, `note-${i}`)).group
  expect(prompts[9].input).not.toContain("note-0")
  expect(prompts[9].input).toContain("note-1")
  const page = await run<{ turns: GroupTurn[] }>("groupHistory", { id: group.id, before: 10 })
  expect(page.turns.map((turn) => turn.seq)).toEqual([2, 3, 4, 5, 6, 7, 8, 9])
})

test("the owner dissolves a group after confirming; its bots and their private chats stay", async () => {
  const group = await create()
  const chatted = await send(group, "hello")
  await expect(run("groupDelete", { id: group.id, updated: group.updated })).rejects.toThrow()
  const blocked = Promise.withResolvers<string>()
  groupDeps.run = () => blocked.promise
  const busy = await send(chatted.group, "again")
  await expect(run("groupDelete", { id: group.id, updated: busy.group.updated })).rejects.toThrow()
  blocked.resolve("done")
  await setImmediate()
  const done = (await read(group.id)).group
  await run("groupDelete", { id: group.id, updated: done.updated })
  expect((await run<{ groups: BotGroup[] }>("groups", {})).groups).toEqual([])
  await expect(read(group.id)).rejects.toThrow()
  await expect(run("groupHistory", { id: group.id, before: 2 })).rejects.toThrow()
  await expect(send(done, "after")).rejects.toThrow()
  await expect(run("groupSave", { ...done, members })).rejects.toThrow()
  const kept = join(dirname(botsDir()), "bot-groups", group.id, "1.json")
  expect(existsSync(kept)).toBe(true)
  expect(members.map(({ id }) => getBot(id)?.taskId)).toEqual(["T-scout", "T-writer", "T-desk"])
  expect(readBotFile("scout", "MEMORY.md")).toBe("private-note")
})
