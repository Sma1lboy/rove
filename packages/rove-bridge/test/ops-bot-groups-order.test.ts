import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setImmediate, setTimeout as tick } from "node:timers/promises"
import { wakeMember } from "@sma1lboy/rove-core/bots/group-session.ts"
import { type BotGroup, type GroupThread, groupBusy } from "@sma1lboy/rove-core/bots/group.ts"
import { createBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import { groupDeps, groupOps } from "../src/ops/bots/bot-groups.ts"
import type { BridgeApi } from "../src/ops/types.ts"
import { fakeApi } from "./task-ops-harness.ts"

const home = process.env.ROVE_HOME_DIR
const original = groupDeps.run
const members = ["scout", "writer", "desk", "quill"].map((id) => ({ id, taskId: `T-${id}` }))
const names = ["Scout", "Writer", "Desk", "Quill"]
const prompts: { id: string; input: string; judge: boolean }[] = []
type Judge = (id: string, input: string) => object
let verdict: Judge = () => ({ speak: false, why: "nothing-new" })
let answer = (id: string) => `result from ${id}`
const api: BridgeApi = {
  ...fakeApi().api,
  async rpc(name, payload) {
    if (name !== "task.get") throw new Error(name)
    const id = (payload as { taskId: string }).taskId
    return { task: { id, connector: "bot" } } as never
  },
}

beforeEach(() => {
  groupDeps.wake = undefined
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-bot-talk-"))
  for (const [i, { id, taskId }] of members.entries()) {
    createBot({ id, name: names[i], soul: `# ${names[i]}\n\nrole-${id}` })
    updateBot(id, { taskId })
  }
  prompts.length = 0
  verdict = () => ({ speak: false, why: "nothing-new" })
  answer = (id) => `result from ${id}`
  groupDeps.run = async (_, bot, input, opts) => {
    prompts.push({ id: bot.id, input, judge: !!opts.judge })
    return opts.judge ? JSON.stringify(verdict(bot.id, input)) : answer(bot.id)
  }
})

afterEach(() => {
  groupDeps.wake = wakeMember
  groupDeps.run = original
  const fixture = process.env.ROVE_HOME_DIR
  if (fixture?.startsWith(join(tmpdir(), "rove-bot-talk-"))) rmSync(fixture, { recursive: true, force: true })
  if (home === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = home
})

const run = <T>(op: string, args: Record<string, unknown>) => groupOps[`bots.${op}`].run(args, { api }) as Promise<T>
const create = (list = members) => run<BotGroup>("groupSave", { name: "Crew", members: list })
const read = (id: string) => run<GroupThread>("groupRead", { id })
async function settle(id: string) {
  for (let i = 0; i < 2000 && groupBusy((await read(id)).turn); i++) await tick(1)
  return read(id)
}
async function send({ id }: BotGroup, text: string, extra: Record<string, unknown> = {}) {
  const { group } = await read(id)
  await run("groupSend", { id, updated: group.updated, text, ...extra })
  return settle(id)
}

test("bots asked together write at the same time and line up by whose first words arrive, and that order stays", async () => {
  const group = await create()
  const live = new Map<string, { say: (text: string) => void; end: (text: string) => void }>()
  groupDeps.run = (_, bot, input, opts) => {
    prompts.push({ id: bot.id, input, judge: !!opts.judge })
    return new Promise((done) => live.set(bot.id, { say: (text) => opts.onText?.(text), end: done }))
  }
  await run("groupSend", { id: group.id, updated: group.updated, text: "@everyone status?" })
  for (let i = 0; i < 50 && live.size < 4; i++) await setImmediate()
  expect(live.size).toBe(4)
  const row = async () =>
    (await read(group.id)).turn?.replies.filter((r) => r.partial || r.text).map((r) => r.member.id)
  live.get("quill")?.say("quill starts")
  live.get("scout")?.say("scout starts")
  expect((await row())?.slice(0, 2)).toEqual(["quill", "scout"])
  live.get("writer")?.end("writer lands whole")
  for (let i = 0; i < 20; i++) await setImmediate()
  expect((await row())?.slice(0, 3)).toEqual(["quill", "scout", "writer"])
  live.get("scout")?.end("scout done")
  live.get("desk")?.end("desk done")
  live.get("quill")?.end("quill done")
  const end = await settle(group.id)
  expect(end.turn?.replies.map((r) => `${r.member.id}:${r.state}`)).toEqual([
    "quill:done",
    "scout:done",
    "writer:done",
    "desk:done",
  ])
})

test("when some bots stay quiet and two join on their own, the one that writes first stays on top", async () => {
  const group = await create()
  const live = new Map<string, { say: (text: string) => void; end: (text: string) => void }>()
  groupDeps.run = (_, bot, input, opts) => {
    prompts.push({ id: bot.id, input, judge: !!opts.judge })
    if (opts.judge)
      return Promise.resolve(JSON.stringify({ speak: bot.id === "scout" || bot.id === "quill", why: "expertise" }))
    return new Promise((done) => live.set(bot.id, { say: (text) => opts.onText?.(text), end: done }))
  }
  await run("groupSend", { id: group.id, updated: group.updated, text: "how should we ship this" })
  for (let i = 0; i < 80 && live.size < 2; i++) await setImmediate()
  const before = (await read(group.id)).turn?.replies.map((r) => r.member.id) ?? []
  const [upper, lower] = ["scout", "quill"].toSorted((a, b) => before.indexOf(a) - before.indexOf(b))
  const shown = async () =>
    (await read(group.id)).turn?.replies.filter((r) => r.partial || r.text).map((r) => r.member.id)
  live.get(lower)?.say("the lower row writes first")
  expect(await shown()).toEqual([lower])
  live.get(upper)?.say("the upper row writes second")
  expect(await shown()).toEqual([lower, upper])
  live.get(upper)?.end("upper finishes first")
  for (let i = 0; i < 20; i++) await setImmediate()
  expect(await shown()).toEqual([lower, upper])
  live.get(lower)?.end("lower finishes last")
  const end = await settle(group.id)
  expect(end.turn?.replies.filter((r) => r.text).map((r) => r.member.id)).toEqual([lower, upper])
})

test("saying hello to everyone ten times gets every bot's answer every time", async () => {
  let group = await create()
  for (let i = 0; i < 10; i++) {
    const next = await send(group, "你们好")
    group = next.group
    expect(next.turn?.replies.filter((r) => r.state === "done")).toHaveLength(names.length)
    expect(next.turn?.calls).toBe(names.length)
  }
})
