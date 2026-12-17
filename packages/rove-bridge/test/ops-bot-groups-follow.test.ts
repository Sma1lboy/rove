import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as tick } from "node:timers/promises"
import { wakeMember } from "@sma1lboy/rove-core/bots/group-session.ts"
import {
  type BoardItem,
  type BotGroup,
  type GroupHandoff,
  type GroupThread,
  groupBusy,
} from "@sma1lboy/rove-core/bots/group.ts"
import { createBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import { groupDeps } from "../src/ops/bots/bot-groups.ts"
import { AREA_OPS } from "../src/ops/index.ts"
import type { BridgeApi } from "../src/ops/types.ts"
import { type Call, fakeApi } from "./task-ops-harness.ts"

const home = process.env.ROVE_HOME_DIR
const original = groupDeps.run
const LIST =
  "Three to start with.\n\n```board\ntodo: Mock the login API\ntodo: Mock the order list\ndecision: Fixtures live in /mocks\n```"
const said: string[] = []
const prompts: string[] = []
let answer: (id: string) => string
let fake: { api: BridgeApi; calls: Call[] }
let issues: { id: number }[] = []
let failing = false

beforeEach(() => {
  groupDeps.wake = undefined
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-bot-follow-"))
  for (const id of ["rivet", "rove"]) {
    createBot({ id, name: id === "rivet" ? "Rivet" : "Rove", soul: `# ${id}` })
    updateBot(id, { taskId: `T-${id}` })
  }
  said.length = 0
  prompts.length = 0
  issues = []
  failing = false
  answer = (id) => (id === "rivet" ? LIST : "I can take the first one.")
  fake = fakeApi({
    "task.get": undefined,
    "issue-create": () => {
      if (failing) throw new Error("MOD_NOT_INSTALLED: the Kanban mod is not installed")
      issues.push({ id: issues.length + 1 })
      return { issues }
    },
  })
  fake.api.rpc = (async (_: string, payload: { taskId: string }) => ({
    task: { id: payload.taskId, connector: "bot", title: "Rove" },
  })) as never
  groupDeps.run = async (_, bot, input, opts) => {
    if (opts.judge) return JSON.stringify({ speak: false, why: "nothing-new" })
    said.push(bot.id)
    prompts.push(input)
    return answer(bot.id)
  }
})

afterEach(() => {
  groupDeps.wake = wakeMember
  groupDeps.run = original
  const fixture = process.env.ROVE_HOME_DIR
  if (fixture?.startsWith(join(tmpdir(), "rove-bot-follow-"))) rmSync(fixture, { recursive: true, force: true })
  if (home === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = home
})

const run = <T>(op: string, args: Record<string, unknown>) => {
  const spec = AREA_OPS[`bots.${op}`]
  if (!spec) throw new Error(`no op ${op}`)
  return spec.run(args, { api: fake.api }) as Promise<T>
}
const create = () =>
  run<BotGroup>("groupSave", {
    name: "Crew",
    members: [
      { id: "rivet", taskId: "T-rivet" },
      { id: "rove", taskId: "T-rove" },
    ],
  })
const read = (id: string) => run<GroupThread>("groupRead", { id })
async function send({ id }: BotGroup, text: string, extra: Record<string, unknown> = {}) {
  const { group } = await read(id)
  await run("groupSend", { id, updated: group.updated, text, ...extra })
  for (let i = 0; i < 2000 && groupBusy((await read(id)).turn); i++) await tick(1)
  const { turn } = await read(id)
  if (!turn) throw new Error("no turn")
  return turn
}
const board = async ({ id }: BotGroup) => run<{ items: BoardItem[]; sent?: GroupHandoff[] }>("boardRead", { id })
const texts = async (group: BotGroup) => (await board(group)).items.map((i) => i.text)
const argvs = (verb: string) => fake.calls.flatMap((c) => ("verb" in c && c.verb === verb ? [c.argv.join("\n")] : []))
const created = () => argvs("issue-create")

test("mock几个任务, then 放呗: the list the bot offered lands on the board under its name, and no bot is asked again", async () => {
  const group = await create()
  const asked = await send(group, "@rivet mock几个任务")
  const before = await texts(group)
  said.length = 0
  const yes = await send(group, "放呗")
  const { items } = await board(group)
  expect(items.map((i) => i.text)).toEqual(["Mock the login API", "Mock the order list", "Fixtures live in /mocks"])
  expect(before).toEqual([])
  expect(said).toEqual([])
  expect(prompts[0]).toContain("you propose, the owner confirms")
  expect(asked.replies[0]).toMatchObject({ text: "Three to start with.", offer: { items: [{ kind: "todo" }, {}, {}] } })
  expect(yes.took).toMatchObject({ state: "added", ref: "1.1", board: ["b-1", "b-2", "b-3"] })
  expect(items[0]).toMatchObject({ from: "1.1", by: { kind: "bot", member: { id: "rivet" } } })
  await expect(run("offerTake", { id: group.id, ref: "1.1" })).rejects.toThrow("Proposal not found")
  await send(group, "好")
  expect(await texts(group)).toHaveLength(3)
  expect(fake.calls).toEqual([])
})

test("先别记到白板 and 白板上有什么？ write nothing, and a bare 好的 or 收到 after an offer is not a yes", async () => {
  const group = await create()
  for (const text of ["@rivet 先别记到白板", "@rivet 白板上有什么？", "@rivet don't put this on the board"]) {
    const turn = await send(group, text)
    expect(turn.replies[0]?.board).toBeUndefined()
    expect(await texts(group)).toEqual([])
  }
  for (const text of ["好的", "收到", "ok"]) {
    await send(group, "@rivet mock几个任务")
    expect((await send(group, text)).took).toEqual({ state: "unclear" })
    expect(await texts(group)).toEqual([])
  }
  await send(group, "@rivet mock几个任务")
  expect((await send(group, "先别记到白板")).took).toMatchObject({ state: "declined" })
  expect(await texts(group)).toEqual([])
})

test("a refusal closes the offer, a change of subject leaves it for the card, and neither writes the board", async () => {
  const group = await create()
  await send(group, "@rivet mock几个任务")
  expect((await send(group, "先不用了")).took).toMatchObject({ state: "declined", ref: "1.1" })
  await expect(run("offerTake", { id: group.id, ref: "1.1" })).rejects.toThrow()
  await send(group, "@rivet 再mock几个任务")
  answer = () => "RDS is fine for now."
  expect((await send(group, "@rivet 我们现在用 RDS，值得迁吗？")).took).toBeUndefined()
  expect((await send(group, "好")).took).toBeUndefined()
  expect(await texts(group)).toEqual([])
  expect((await run<{ added: string[] }>("offerTake", { id: group.id, ref: "3.1", picks: [1] })).added).toEqual(["b-1"])
  expect(await texts(group)).toEqual(["Mock the order list"])
})

test("when another bot spoke after the offer, or two offers wait, a yes writes nothing until the owner picks one", async () => {
  const group = await create()
  let n = 0
  answer = () => (n++ ? "I can take the first one." : LIST)
  const first = await send(group, "@rivet @rove mock几个任务")
  expect(first.replies.at(-1)?.offer).toBeUndefined()
  expect((await send(group, "放呗")).took).toEqual({ state: "unclear" })
  expect(await texts(group)).toEqual([])
  answer = () => LIST
  await send(group, "@rivet @rove 各自再列一份")
  expect((await send(group, "可以")).took).toEqual({ state: "unclear" })
  expect(await texts(group)).toEqual([])
  for (const read of ["收到", "知道了", "谢谢", "收到，谢谢", "got it, thanks"]) {
    await send(group, read, { replyTo: "3.2" })
    expect(await texts(group)).toEqual([])
  }
  expect((await send(group, "放呗", { replyTo: "3.2" })).took).toMatchObject({ state: "added", ref: "3.2" })
  expect((await board(group)).items.every((i) => i.from === "3.2")).toBe(true)
  await run("offerTake", { id: group.id, ref: "3.1" })
  expect(await texts(group)).toHaveLength(3)
})

test("one message goes to a workspace's Kanban once, carrying only its own text, and a failure records nothing", async () => {
  const group = await create()
  await send(group, "这段只在群里说，别带走")
  answer = () => "Ship the mock server first."
  await send(group, "@rove 先做哪个？")
  const args = { id: group.id, from: "2.1", to: "issue", repo: "/work/shop" }
  const { text: seen } = await run<{ text: string }>("handOff", { ...args, dry: true })
  failing = true
  await expect(run("handOff", { ...args, seen })).rejects.toThrow("MOD_NOT_INSTALLED")
  expect((await board(group)).sent).toBeUndefined()
  failing = false
  const shown = await run<{ text: string }>("handOff", { ...args, dry: true })
  expect(created()).toHaveLength(1)
  const done = await run<{ handoff: GroupHandoff; same?: boolean }>("handOff", { ...args, seen })
  expect(created().at(-1)).toContain(`--body=${shown.text}`)
  expect(done.handoff).toMatchObject({ from: "2.1", to: { kind: "issue", repo: "/work/shop", issue: 1 } })
  const argv = created().at(-1) ?? ""
  expect(argv).toContain("Ship the mock server first.")
  expect(argv).toContain('From the group chat "Crew", said by Rove.')
  expect(argv).not.toContain("别带走")
  expect(await run<{ same?: boolean }>("handOff", { ...args, seen })).toMatchObject({
    same: true,
    handoff: { id: "h-1" },
  })
  expect(created()).toHaveLength(2)
  expect((await run<{ handoff: GroupHandoff }>("handOff", { ...args, seen, repo: "/work/api" })).handoff.id).toBe("h-2")
  await expect(run("handOff", { ...args, from: "9.1" })).rejects.toThrow("Message not found")
})

test("a board item goes to a session by name, and the board says where it went", async () => {
  const group = await create()
  await run("boardAdd", { id: group.id, kind: "todo", text: "Mock the login API" })
  const args = { id: group.id, item: "b-1", to: "session", task: "T-rove" }
  const shown = await run<{ text: string }>("handOff", { ...args, dry: true })
  expect(argvs("send")).toEqual([])
  expect((await board(group)).sent).toBeUndefined()
  const { handoff } = await run<{ handoff: GroupHandoff }>("handOff", { ...args, seen: shown.text })
  expect(argvs("send")[0]).toContain(`--prompt=${shown.text}`)
  expect(handoff).toMatchObject({ item: "b-1", to: { kind: "session", task: "T-rove", name: "Rove" } })
  expect(argvs("send")).toHaveLength(1)
  expect(argvs("send")[0]).toContain("The owner hands this to you:\n\nMock the login API")
  expect(await run<{ same?: boolean }>("handOff", { ...args, seen: shown.text })).toMatchObject({ same: true })
  expect(argvs("send")).toHaveLength(1)
  expect((await board(group)).sent).toHaveLength(1)
  await run("boardAdd", { id: group.id, kind: "todo", text: "Mock the login API" })
  expect(await texts(group)).toEqual(["Mock the login API"])
})

test("near a full board, a taken suggestion says which lines landed and keeps the ones that did not fit", async () => {
  const group = await create()
  for (let i = 0; i < 98; i++) await run("boardAdd", { id: group.id, kind: "point", text: `kept ${i}` })
  await send(group, "@rivet mock几个任务")
  const first = await run<{ added: string[]; left: number }>("offerTake", {
    id: group.id,
    ref: "1.1",
    picks: [0, 1, 2],
  })
  const reply = (await read(group.id)).turn?.replies[0]
  expect(reply?.offer).toEqual({ items: [{ kind: "decision", text: "Fixtures live in /mocks" }], full: true })
  expect(reply?.board).toEqual(["b-99", "b-100"])
  expect(first).toMatchObject({ added: ["b-99", "b-100"], left: 1 })
  expect(await texts(group)).toHaveLength(100)
  expect(await run<object>("offerTake", { id: group.id, ref: "1.1" })).toEqual({
    added: [],
    same: [],
    left: 1,
  })
  await run("boardRemove", { id: group.id, item: "b-1" })
  expect((await send(group, "放呗")).took).toMatchObject({ state: "added", board: ["b-101"] })
  expect((await read(group.id)).turn?.replies).toEqual([])
  expect((await texts(group)).at(-1)).toBe("Fixtures live in /mocks")
  answer = () => "One more.\n\n```board\ntodo: Mock the cart\n```"
  await send(group, "@rivet 再来一个")
  expect((await send(group, "放呗")).took).toMatchObject({ state: "added", board: [], left: 1 })
  expect(await texts(group)).toHaveLength(100)
})

test("told to write three lines on a board with room for two, the reply counts two and keeps the third to add later", async () => {
  const group = await create()
  for (let i = 0; i < 98; i++) await run("boardAdd", { id: group.id, kind: "point", text: `kept ${i}` })
  const turn = await send(group, "@rivet 把这三项记到白板")
  expect(turn.replies[0]?.board).toEqual(["b-99", "b-100"])
  expect(turn.replies[0]?.offer).toEqual({ items: [{ kind: "decision", text: "Fixtures live in /mocks" }], full: true })
  answer = () => LIST
  const again = await send(group, "@rivet @rove 把这三项记到白板")
  expect(again.replies.map((r) => [r.board, r.offer?.full])).toEqual([
    [["b-99", "b-100"], true],
    [["b-99", "b-100"], true],
  ])
  expect(await texts(group)).toHaveLength(100)
  await run("boardRemove", { id: group.id, item: "b-1" })
  expect(await run<object>("offerTake", { id: group.id, ref: "1.1" })).toMatchObject({ added: ["b-101"], left: 0 })
  for (const ref of ["2.1", "2.2"])
    expect(await run<object>("offerTake", { id: group.id, ref })).toMatchObject({ added: [], same: ["b-101"] })
  const all = await texts(group)
  expect(all.filter((text) => text === "Fixtures live in /mocks")).toHaveLength(1)
  expect(all.filter((text) => text === "Mock the login API")).toHaveLength(1)
})

test("a hand-off sends only what the dialog showed: a changed text is refused and nothing goes out", async () => {
  const group = await create()
  await run("boardAdd", { id: group.id, kind: "todo", text: "Mock the login API" })
  const args = { id: group.id, item: "b-1", to: "session", task: "T-rove" }
  const { text: seen } = await run<{ text: string }>("handOff", { ...args, dry: true })
  const now = await read(group.id)
  await run("groupSave", { id: group.id, updated: now.group.updated, name: "Renamed", members: now.group.members })
  await expect(run("handOff", { ...args, seen })).rejects.toThrow("changed")
  await expect(run("handOff", args)).rejects.toThrow()
  expect(argvs("send")).toEqual([])
  expect((await board(group)).sent).toBeUndefined()
  const again = await run<{ text: string }>("handOff", { ...args, dry: true })
  await run("handOff", { ...args, seen: again.text })
  expect(argvs("send")).toEqual([`--task-id=T-rove\n--plain\n--prompt=${again.text}`])
})
