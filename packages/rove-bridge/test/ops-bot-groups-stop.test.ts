import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { setImmediate } from "node:timers/promises"
import { writeBotFile } from "@sma1lboy/rove-core/bots/bot-files.ts"
import { wakeMember } from "@sma1lboy/rove-core/bots/group-session.ts"
import { type BotGroup, type GroupThread, type GroupTurn, groupBusy } from "@sma1lboy/rove-core/bots/group.ts"
import { botsDir, createBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import { groupDeps, groupOps } from "../src/ops/bots/bot-groups.ts"
import type { BridgeApi } from "../src/ops/types.ts"
import { fakeApi } from "./task-ops-harness.ts"

const home = process.env.ROVE_HOME_DIR
const original = groupDeps.run
const budget = groupDeps.budget
const members = ["scout", "writer", "desk"].map((id) => ({ id, taskId: `T-${id}` }))
const names = ["Scout", "Writer", "编辑"]
const hidden = new Set<string>()
const prompts: { id: string; input: string; judge: boolean }[] = []
let wants: (id: string, input: string) => boolean = () => true
const soFar = (input: string) => input.split("Said in reply so far")[1] ?? ""
const speak = (yes: boolean) => JSON.stringify({ speak: yes, why: yes ? "adds" : "nothing-new" })
const api: BridgeApi = {
  ...fakeApi().api,
  async rpc(name, payload) {
    if (name !== "task.get") throw new Error(name)
    const id = (payload as { taskId: string }).taskId
    return { task: { id, connector: "bot", archived: hidden.has(id) } } as never
  },
}

beforeEach(() => {
  groupDeps.wake = undefined
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-bot-group-"))
  for (const [i, { id, taskId }] of members.entries()) {
    createBot({ id, name: names[i], soul: `role-${id}` })
    updateBot(id, { taskId })
    writeBotFile(id, "MEMORY.md", "private-note")
  }
  hidden.clear()
  prompts.length = 0
  wants = (id, input) => !soFar(input).includes(`result from ${id}`)
  groupDeps.run = async (_, bot, input, opts) => {
    prompts.push({ id: bot.id, input, judge: !!opts.judge })
    return opts.judge ? speak(wants(bot.id, input)) : `result from ${bot.id} @Scout`
  }
})

afterEach(() => {
  groupDeps.wake = wakeMember
  groupDeps.run = original
  groupDeps.budget = budget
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

async function settle(id: string) {
  for (let i = 0; i < 200 && groupBusy((await read(id)).turn); i++) await setImmediate()
  return read(id)
}

async function send({ id, updated }: BotGroup, text: string, extra: Record<string, unknown> = {}) {
  await run("groupSend", { id, updated, text, ...extra })
  return settle(id)
}

const turnOf = async (id: string) => (await read(id)).turn
const queueOf = async (id: string) => (await read(id)).queue ?? []

test("the owner's own face is saved, read back, refused when malformed and cleared by null", async () => {
  expect(await run<{ look?: unknown }>("ownerLook", {})).toEqual({})
  const look = { hair: "bob", color: "#f58a4b", acc: ["glasses"] }
  await run("ownerLookSet", { look })
  expect(await run<{ look?: unknown }>("ownerLook", {})).toEqual({ look })
  await expect(run("ownerLookSet", { look: { hair: "../x" } })).rejects.toThrow('look: no hair "../x"')
  expect(await run<{ look?: unknown }>("ownerLook", {})).toEqual({ look })
  expect((await run<{ groups: unknown[] }>("groups", {})).groups).toEqual([])
  const plush = { shape: "ghost", color: "#3b93f0", face: "shy", character: "nexo" }
  await run("ownerLookSet", { look: plush })
  expect(await run<{ look?: unknown }>("ownerLook", {})).toEqual({ look: plush })
  await expect(run("ownerLookSet", { look: { shape: "../x" } })).rejects.toThrow('look: no shape "../x"')
  await run("ownerLookSet", { look: null })
  expect(await run<{ look?: unknown }>("ownerLook", {})).toEqual({})
})

test("after a restart cut a reply short, reading never runs a bot; the owner resumes the waiting message", async () => {
  const group = await create()
  const blocked = Promise.withResolvers<string>()
  groupDeps.run = () => blocked.promise
  await run("groupSend", { id: group.id, updated: group.updated, text: "first" })
  const busy = await read(group.id)
  await run("groupSend", { id: group.id, updated: busy.group.updated, text: "waiting", queue: true })
  const turnFile = join(dirname(botsDir()), "bot-groups", group.id, "1.json")
  writeFileSync(turnFile, readFileSync(turnFile, "utf8").replace(/"pid":\d+/, '"pid":999999'))
  groupDeps.run = async (_, bot, input, opts) => {
    prompts.push({ id: bot.id, input, judge: !!opts.judge })
    return speak(false)
  }
  for (let i = 0; i < 3; i++) await read(group.id)
  await setImmediate()
  expect(prompts).toHaveLength(0)
  expect((await read(group.id)).turn).toMatchObject({ ended: "interrupted" })
  expect((await queueOf(group.id)).map((q) => q.text)).toEqual(["waiting"])
  await run("groupResume", { id: group.id })
  await settle(group.id)
  expect(prompts).toHaveLength(3)
  expect((await turnOf(group.id))?.text).toBe("waiting")
  blocked.resolve("x")
})

test("stop kills the call in flight, runs nothing after it, and drops a late answer", async () => {
  const group = await create()
  groupDeps.run = (_, bot, input, opts) => {
    prompts.push({ id: bot.id, input, judge: !!opts.judge })
    return new Promise((_, reject) => opts.signal?.addEventListener("abort", () => reject(new Error("killed"))))
  }
  await run("groupSend", { id: group.id, updated: group.updated, text: "hello" })
  for (let i = 0; i < 50 && !prompts.length; i++) await setImmediate()
  const busy = await read(group.id)
  expect(busy.turn?.replies.map((r) => `${r.state}:${r.stage}`)).toEqual([
    "pending:judge",
    "pending:judge",
    "pending:judge",
  ])
  await expect(run("groupStop", { id: group.id, seq: busy.group.seq + 1 })).rejects.toThrow()
  await run("groupStop", { id: group.id, seq: busy.group.seq })
  const stopped = await settle(group.id)
  expect(prompts).toHaveLength(3)
  expect(stopped.turn?.ended).toBe("stopped")
  expect(stopped.turn?.replies).toEqual([])

  const late = Promise.withResolvers<string>()
  groupDeps.run = async (_, bot, input, opts) => {
    prompts.push({ id: bot.id, input, judge: !!opts.judge })
    return late.promise
  }
  await run("groupSend", { id: group.id, updated: stopped.group.updated, text: "again" })
  for (let i = 0; i < 50 && prompts.length < 6; i++) await setImmediate()
  const second = await read(group.id)
  await run("groupStop", { id: group.id, seq: second.group.seq })
  late.resolve(speak(true))
  const done = await settle(group.id)
  expect(prompts).toHaveLength(6)
  expect(done.turn?.replies).toEqual([])
})

test("stopping mid-reply keeps the words already shown, and a bot that had not started leaves no line", async () => {
  const group = await create()
  groupDeps.run = (_, bot, input, opts) => {
    prompts.push({ id: bot.id, input, judge: !!opts.judge })
    if (bot.id === "scout") opts.onText?.("Half a thought")
    return new Promise((_, reject) => opts.signal?.addEventListener("abort", () => reject(new Error("killed"))))
  }
  await run("groupSend", { id: group.id, updated: group.updated, text: "@Scout explain" })
  for (let i = 0; i < 50 && prompts.length < 3; i++) await setImmediate()
  const busy = await read(group.id)
  expect(busy.turn?.replies.find((r) => r.typing)).toMatchObject({ partial: "Half a thought", state: "pending" })
  await run("groupStop", { id: group.id, seq: busy.group.seq })
  const { turn } = await settle(group.id)
  expect(turn?.replies).toHaveLength(1)
  expect(turn?.replies[0]).toMatchObject({ state: "stopped", text: "Half a thought", member: { id: "scout" } })
  expect(turn?.ended).toBe("stopped")
})

test("a short halt sent during a reply stops it and goes out next; an ordinary message waits its turn", async () => {
  const group = await create()
  let hang = true
  groupDeps.run = (_, bot, input, opts) => {
    prompts.push({ id: bot.id, input, judge: !!opts.judge })
    if (opts.judge) return Promise.resolve(speak(false))
    if (!hang) return Promise.resolve(`result from ${bot.id}`)
    opts.onText?.("Step one")
    return new Promise((_, reject) => opts.signal?.addEventListener("abort", () => reject(new Error("killed"))))
  }
  await run("groupSend", { id: group.id, updated: group.updated, text: "@Scout the long plan" })
  for (let i = 0; i < 50 && prompts.length < 3; i++) await setImmediate()
  const busy = await read(group.id)
  await run("groupSend", { id: group.id, updated: busy.group.updated, text: "also check costs", queue: true })
  expect(groupBusy((await read(group.id)).turn)).toBe(true)
  expect((await read(group.id)).queue).toHaveLength(1)
  hang = false
  await run("groupSend", { id: group.id, updated: busy.group.updated, text: "等等，先别管这个了", queue: true })
  const end = await settle(group.id)
  const all = await run<{ turns: GroupTurn[] }>("groupHistory", { id: group.id, before: end.group.seq + 1 })
  expect(all.turns.map((t) => t.text)).toEqual(["@Scout the long plan", "also check costs", "等等，先别管这个了"])
  expect(all.turns[0].ended).toBe("stopped")
  expect(all.turns[0].replies.find((r) => r.member.id === "scout")).toMatchObject({
    state: "stopped",
    text: "Step one",
  })
  expect(end.queue).toBeUndefined()
})

test("two groups made with one name stay apart: the second is numbered and each row shows its own last line", async () => {
  const first = await create()
  const second = await create()
  expect([first.name, second.name]).toEqual(["Brief", "Brief 2"])
  wants = () => false
  await send(second, "ship   *it*\n- today: a_b_c, 2 * 3, #12")
  const { groups } = await run<{ groups: BotGroup[] }>("groups", {})
  expect(groups.map((g) => [g.name, g.last])).toEqual([
    ["Brief 2", "ship it today: a_b_c, 2 * 3, #12"],
    ["Brief", undefined],
  ])
})

test("a group row shows who spoke last, and shows writing only once a reply's first words are out", async () => {
  const group = await create()
  let release = () => {}
  const gate = new Promise<void>((done) => {
    release = done
  })
  let words: ((text: string) => void) | undefined
  groupDeps.run = async (_, __, ___, opts) => {
    if (opts.judge) return speak(false)
    words = opts.onText
    await gate
    return "**Done**, shipping\ntoday"
  }
  await run("groupSend", { id: group.id, updated: group.updated, text: "@Writer ship it" })
  const row = async () =>
    (await run<{ groups: BotGroup[] }>("groups", {})).groups.map((g) => [g.last, g.lastBy, g.busy, g.writing])
  for (let i = 0; i < 200 && !words; i++) await setImmediate()
  expect(await row()).toEqual([["@Writer ship it", undefined, true, undefined]])
  words?.("Done")
  expect(await row()).toEqual([["@Writer ship it", undefined, true, true]])
  release()
  await settle(group.id)
  expect(await row()).toEqual([["Done, shipping today", "Writer", undefined, undefined]])
})
