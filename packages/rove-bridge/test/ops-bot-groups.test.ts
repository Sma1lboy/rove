import { afterEach, beforeEach, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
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

const turnOf = async (id: string) => (await read(id)).turn
const queueOf = async (id: string) => (await read(id)).queue ?? []

test("a discussion runs each addressed bot again after reading the others, capped at two rounds", async () => {
  const group = await create()
  const { turn } = await send({ ...group }, "@Scout @Writer pick a name")
  expect(turn?.replies).toHaveLength(2)
  await expect(
    run("groupSend", { id: group.id, updated: (await read(group.id)).group.updated, text: "x", rounds: 3 }),
  ).rejects.toThrow()
  const now = (await read(group.id)).group
  await run("groupSend", { id: now.id, updated: now.updated, text: "@Scout @Writer discuss", rounds: 2 })
  await setImmediate()
  const done = await turnOf(group.id)
  expect(prompts.slice(2).map((p) => p.id)).toEqual(["scout", "writer", "scout", "writer"])
  expect(prompts[4].input).toContain("result from writer")
  expect(prompts[4].input).toContain("round 2 of 2")
  expect(done?.replies.map((r) => r.round ?? 1)).toEqual([1, 1, 2, 2])
  expect(done?.rounds).toBe(2)
})

test("a message sent during a reply waits in a queue the owner can cancel, then goes out once, in order", async () => {
  const group = await create()
  const gates: PromiseWithResolvers<string>[] = []
  groupDeps.run = async (_, bot, input) => {
    prompts.push({ id: bot.id, input })
    const gate = Promise.withResolvers<string>()
    gates.push(gate)
    return gate.promise
  }
  const busy = await send(group, "first")
  const queued = (text: string) =>
    run<{ queued?: string }>("groupSend", { id: group.id, updated: busy.group.updated, text, queue: true })
  const second = await queued("second")
  const third = await queued("third")
  await queued("fourth")
  expect((await queueOf(group.id)).map((q) => q.text)).toEqual(["second", "third", "fourth"])
  await run("groupCancel", { id: group.id, queued: third.queued })
  expect((await queueOf(group.id)).map((q) => q.text)).toEqual(["second", "fourth"])
  await expect(run("groupCancel", { id: group.id, queued: third.queued })).rejects.toThrow()
  await Promise.all([read(group.id), read(group.id)])
  gates[0].resolve("one")
  await setImmediate()
  await Promise.all([read(group.id), read(group.id)])
  expect(prompts.map((p) => p.input.split("\n").at(-1))).toHaveLength(2)
  expect((await turnOf(group.id))?.text).toBe("second")
  await expect(run("groupCancel", { id: group.id, queued: second.queued })).rejects.toThrow()
  gates[1].resolve("two")
  await setImmediate()
  gates[2]?.resolve("three")
  await setImmediate()
  expect(prompts).toHaveLength(3)
  expect((await turnOf(group.id))?.text).toBe("fourth")
  expect(await queueOf(group.id)).toEqual([])
})

test("a queued message is held back, not sent to new members, when the group changed before it went out", async () => {
  const group = await create()
  const blocked = Promise.withResolvers<string>()
  groupDeps.run = () => blocked.promise
  const busy = await send(group, "first")
  await run("groupSend", { id: group.id, updated: busy.group.updated, text: "for the old members", queue: true })
  const turnFile = join(dirname(botsDir()), "bot-groups", group.id, "1.json")
  writeFileSync(turnFile, readFileSync(turnFile, "utf8").replace(/"pid":\d+/, '"pid":999999'))
  const edited = await run<BotGroup>("groupSave", {
    id: group.id,
    updated: busy.group.updated,
    name: "Brief",
    members: members.slice(1),
  })
  groupDeps.run = async (_, bot, input) => {
    prompts.push({ id: bot.id, input })
    return "late"
  }
  expect((await read(group.id)).queue?.map((q) => q.state)).toEqual([undefined])
  await run("groupResume", { id: group.id })
  await setImmediate()
  const after = await read(group.id)
  expect(prompts).toHaveLength(0)
  expect(after.queue?.map((q) => q.state)).toEqual(["stale"])
  expect(edited.members.map((m) => m.id)).toEqual(["writer", "desk"])
  blocked.resolve("x")
})

test("attached text files reach the bot's prompt; images are named as unreadable; filenames never route", async () => {
  const dir = join(dirname(botsDir()), "attachments")
  mkdirSync(dir, { recursive: true })
  const note = join(dir, "attach-1-plan-@writer.txt")
  writeFileSync(note, "secret-plan-42")
  const chinese = join(dir, "attach-3-群聊附件.txt")
  writeFileSync(chinese, "群聊附件".repeat(3000))
  const image = join(dir, "attach-2-shot.png")
  writeFileSync(image, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  const group = await create()
  await run("groupSend", { id: group.id, updated: group.updated, text: "see files", files: [note, image, chinese] })
  await setImmediate()
  const last = prompts.at(-1)
  expect(last?.id).toBe("scout")
  expect(last?.input).toContain("secret-plan-42")
  expect(last?.input).toContain("cannot open")
  expect(last?.input).toContain("群聊附件群聊附件")
  expect(last?.input).toContain("the rest was cut")
  expect((await turnOf(group.id))?.files?.map((f) => f.kind)).toEqual(["text", "image", "text"])
  const outside = join(dirname(botsDir()), "outside.txt")
  writeFileSync(outside, "nope")
  const later = (await read(group.id)).group
  await expect(
    run("groupSend", { id: later.id, updated: later.updated, text: "x", files: [outside] }),
  ).rejects.toThrow()
})

test("after a restart cut a reply short, reading never runs a bot; the owner resumes the waiting message", async () => {
  const group = await create()
  const blocked = Promise.withResolvers<string>()
  groupDeps.run = () => blocked.promise
  const busy = await send(group, "first")
  await run("groupSend", { id: group.id, updated: busy.group.updated, text: "waiting", queue: true })
  const turnFile = join(dirname(botsDir()), "bot-groups", group.id, "1.json")
  writeFileSync(turnFile, readFileSync(turnFile, "utf8").replace(/"pid":\d+/, '"pid":999999'))
  groupDeps.run = async (_, bot, input) => {
    prompts.push({ id: bot.id, input })
    return "ok"
  }
  for (let i = 0; i < 3; i++) await read(group.id)
  await setImmediate()
  expect(prompts).toHaveLength(0)
  expect((await queueOf(group.id)).map((q) => q.text)).toEqual(["waiting"])
  await run("groupResume", { id: group.id })
  await setImmediate()
  expect(prompts).toHaveLength(1)
  expect((await turnOf(group.id))?.text).toBe("waiting")
  blocked.resolve("x")
})

test("stop ends the replies that have not started; the running one finishes", async () => {
  const group = await create()
  const blocked = Promise.withResolvers<string>()
  groupDeps.run = async (_, bot, input) => {
    prompts.push({ id: bot.id, input })
    return blocked.promise
  }
  const busy = await send(group, "@Scout @Writer discuss")
  await expect(run("groupStop", { id: group.id, seq: busy.group.seq + 1 })).rejects.toThrow()
  await run("groupStop", { id: group.id, seq: busy.group.seq })
  blocked.resolve("ok")
  await setImmediate()
  await setImmediate()
  expect(prompts.map((p) => p.id)).toEqual(["scout"])
  expect((await turnOf(group.id))?.replies.map((r) => r.state)).toEqual(["done", "stopped"])
})

test("a discussion with no one named includes every member; naming one bot cannot start a discussion", async () => {
  const group = await create()
  await expect(
    run("groupSend", { id: group.id, updated: group.updated, text: "@Scout alone", rounds: 2 }),
  ).rejects.toThrow()
  await run("groupSend", { id: group.id, updated: group.updated, text: "tea or coffee?", rounds: 2 })
  await setImmediate()
  expect(prompts.map((p) => p.id)).toEqual(["scout", "writer", "desk", "scout", "writer", "desk"])
})
