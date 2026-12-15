import { afterEach, beforeEach, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { setImmediate } from "node:timers/promises"
import { type BotGroup, type GroupThread, type GroupTurn, groupBusy } from "@sma1lboy/rove-core/bots/group.ts"
import { botsDir, createBot, getBot, readBotFile, updateBot, writeBotFile } from "@sma1lboy/rove-core/bots/store.ts"
import { groupDeps, groupOps } from "../src/ops/bot-groups.ts"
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

const replies = () => prompts.filter((p) => !p.judge)
const states = (turn: GroupTurn | null) => turn?.replies.map((r) => `${r.member.id}:${r.state}`)

test("every member judges each owner message and only those who choose to speak reply, within this group", async () => {
  wants = (id, input) => id !== "scout" && !soFar(input).includes(`result from ${id}`)
  const group = await create()
  const first = await send(group, "draft the launch note")
  expect(prompts.map((p) => `${p.id}${p.judge ? "?" : "!"}`)).toEqual([
    "writer?",
    "desk?",
    "scout?",
    "writer!",
    "desk!",
    "scout?",
  ])
  expect(states(first.turn)).toEqual(["writer:done", "desk:done", "scout:silent"])
  expect(first.turn).toMatchObject({ calls: 6, ended: "quiet" })
  expect(first.turn?.open).toBeUndefined()
  const desk = replies()[1].input
  expect(desk).toContain("role-desk")
  expect(desk).not.toContain("role-writer")
  expect(desk).not.toContain("private-note")
  expect(prompts[0].input).toContain('"speak":true|false')
  expect(desk).toContain("answer with exactly PASS")
  expect(replies()[0].input).toContain("answer with exactly PASS")
  const other = await create()
  const before = prompts.length
  await send(other, "new topic")
  expect(prompts.slice(before).some((p) => p.input.includes("draft the launch note"))).toBe(false)
  const history = await run<{ turns: GroupTurn[] }>("groupHistory", { id: group.id, before: 2 })
  expect(first.turn).toEqual(history.turns[0])
  expect(JSON.stringify(await run("groups", {}))).not.toContain("result from")
})

test("an @mentioned bot answers without a judgment, others join only by their own, @everyone has every bot answer, no @ has no default", async () => {
  wants = () => false
  const group = await create()
  const named = await send(group, "@Scout what now?")
  expect(prompts.map((p) => `${p.id}${p.judge ? "?" : "!"}`)).toEqual(["scout!", "desk?", "writer?"])
  expect(prompts[0].input).toContain("The owner addressed you")
  expect(states(named.turn)).toEqual(["scout:done", "desk:silent", "writer:silent"])
  expect(named.turn).toMatchObject({ calls: 3, ended: "quiet" })
  wants = (id, input) => id === "desk" && !soFar(input).includes("result from desk")
  const both = await send(named.group, "@Scout again")
  expect(states(both.turn)?.toSorted()).toEqual(["desk:done", "scout:done", "writer:silent"])
  wants = () => false
  const everyone = await send(both.group, "@everyone anything?")
  expect(states(everyone.turn)?.toSorted()).toEqual(["desk:done", "scout:done", "writer:done"])
  const plain = await send(everyone.group, "plain")
  expect(states(plain.turn)?.every((s) => s.endsWith(":silent"))).toBe(true)
  expect(plain.turn).toMatchObject({ calls: 3, ended: "quiet" })
  await send(plain.group, "@nobody here")
  expect((await read(group.id)).turn?.replies).toHaveLength(3)
})

test("a judgment with a few stray characters before its JSON line still counts", async () => {
  const group = await create()
  groupDeps.run = async (_, bot, input, opts) => {
    prompts.push({ id: bot.id, input, judge: !!opts.judge })
    if (!opts.judge) return `result from ${bot.id}`
    return bot.id === "writer" && !soFar(input).includes("result from writer")
      ? '别别{"speak":true,"why":"expertise"}'
      : speak(false)
  }
  const { turn } = await send(group, "hello")
  expect(states(turn)).toEqual(["writer:done", "desk:silent", "scout:silent"])
})

test("a judgment that is not exactly the JSON line fails quietly and never starts a reply", async () => {
  const group = await create()
  let n = 0
  groupDeps.run = async (_, bot, input, opts) => {
    prompts.push({ id: bot.id, input, judge: !!opts.judge })
    if (n++ === 1) throw new Error("private error")
    return (
      ['Sure, I think I should add something! {"speak":true,"why":"adds"}', "", '{"speak":"yes","why":"adds"}'][
        n - 1
      ] ?? "{}"
    )
  }
  const { turn } = await send(group, "hello")
  expect(replies()).toHaveLength(0)
  expect(turn?.replies.map((r) => `${r.state}:${r.stage}`)).toEqual(["failed:judge", "failed:judge", "failed:judge"])
  expect(JSON.stringify(turn)).not.toContain("private error")
})

test("bots do not keep answering each other: one named in a later reply gets one more say, and nobody judges its own reply", async () => {
  wants = () => true
  const group = await create()
  const quiet = await send(group, "argue")
  expect(quiet.turn).toMatchObject({ calls: 6, ended: "quiet" })
  prompts.length = 0
  groupDeps.run = async (_, bot, input, opts) => {
    prompts.push({ id: bot.id, input, judge: !!opts.judge })
    return opts.judge ? speak(true) : `result from ${bot.id}, unlike what ${names[0]} said`
  }
  const { turn } = await send(quiet.group, "argue more")
  const order = prompts.map((p) => `${p.id}${p.judge ? "?" : "!"}`)
  expect(order.slice(6)).toEqual([`${members[0].id}?`, `${members[0].id}!`])
  expect(order.slice(3, 6).toSorted()).toEqual(["desk!", "scout!", "writer!"])
  expect(turn).toMatchObject({ calls: 8, ended: "quiet" })
  expect(prompts.at(-2)?.input).toContain("a later reply names you")
})

test("a bot that finds its point already made passes, and leaves no line", async () => {
  let land = () => {}
  const landed = new Promise<void>((done) => {
    land = () => setTimeout(done, 5)
  })
  groupDeps.run = async (_, bot, input, opts) => {
    prompts.push({ id: bot.id, input, judge: !!opts.judge })
    if (opts.judge) {
      if (bot.id !== "writer") await landed
      return speak(true)
    }
    if (input.includes("result from")) return " pass. "
    queueMicrotask(land)
    return `result from ${bot.id}`
  }
  const group = await create()
  const { turn } = await send(group, "thoughts on the plan")
  expect(states(turn)).toEqual(["writer:done", "desk:silent", "scout:silent"])
  expect(turn?.replies.filter((r) => r.text).map((r) => r.text)).toEqual(["result from writer"])
  expect(turn).toMatchObject({ calls: 6, ended: "quiet" })
  const named = await send((await read(group.id)).group, `@${names[2]} go on`)
  expect(named.turn?.replies.find((r) => r.member.id === "desk")).toMatchObject({ state: "done", text: " pass. " })
})

test("bots called together answer at the same time, and the others judge alongside without waiting", async () => {
  const group = await run<BotGroup>("groupSave", { name: "Four", members })
  const open: string[] = []
  let most = 0
  const release: (() => void)[] = []
  groupDeps.run = (_, bot, input, opts) => {
    prompts.push({ id: bot.id, input, judge: !!opts.judge })
    if (opts.judge) return Promise.resolve(speak(false))
    open.push(bot.id)
    most = Math.max(most, open.length)
    return new Promise((done) =>
      release.push(() => {
        open.splice(open.indexOf(bot.id), 1)
        done(`result from ${bot.id}`)
      }),
    )
  }
  await run("groupSend", { id: group.id, updated: group.updated, text: `@${names[1]}，@${names[2]}你俩对一下` })
  for (let i = 0; i < 50 && prompts.length < 3; i++) await setImmediate()
  expect(prompts.map((p) => `${p.id}${p.judge ? "?" : "!"}`).toSorted()).toEqual(["desk!", "scout?", "writer!"])
  expect(most).toBe(2)
  for (const go of release) go()
  const end = await settle(group.id)
  expect(end.turn).toMatchObject({ calls: 3, ended: "quiet" })
})

test("the fuse counts the reply before starting it, and running out of time ends the turn mid-call", async () => {
  wants = () => true
  groupDeps.budget = { calls: 5, ms: 60_000 }
  const group = await create()
  const counted = await send(group, "argue")
  expect(counted.turn).toMatchObject({ calls: 5, ended: "fuse" })
  expect(prompts).toHaveLength(5)
  groupDeps.budget = { calls: 24, ms: 20 }
  groupDeps.run = (_, bot, input, opts) => {
    prompts.push({ id: bot.id, input, judge: !!opts.judge })
    return new Promise((_, reject) => opts.signal?.addEventListener("abort", () => reject(new Error("killed"))))
  }
  await run("groupSend", { id: group.id, updated: counted.group.updated, text: "slow" })
  for (let i = 0; i < 100 && groupBusy((await read(group.id)).turn); i++) await new Promise((r) => setTimeout(r, 5))
  const slow = (await read(group.id)).turn
  expect(slow?.ended).toBe("fuse")
  expect(slow?.replies).toEqual([])
})

test("a re-asked bot sees the newest reply and what it already said, even after long replies", async () => {
  groupDeps.run = async (_, bot, input, opts) => {
    prompts.push({ id: bot.id, input, judge: !!opts.judge })
    if (opts.judge) return speak(!input.includes("What you already said"))
    return `${"x".repeat(6000)} ${names[1]} END-${bot.id}`
  }
  const group = await create()
  await send(group, "long answers please")
  const again = prompts.filter((p) => p.judge && p.input.includes("asked again"))
  expect(again.length).toBeGreaterThan(0)
  for (const p of again) expect(soFar(p.input)).toMatch(/END-\w+"\}\n/)
  expect((await read(group.id)).turn?.ended).toBe("quiet")
})

test("a hidden member and a failed engine do not block the others or leak raw errors", async () => {
  const group = await create()
  hidden.add("T-writer")
  groupDeps.run = async (_, bot, input, opts) => {
    prompts.push({ id: bot.id, input, judge: !!opts.judge })
    if (opts.judge) return speak(!soFar(input).includes(`from ${bot.id}`))
    if (bot.id === "scout") throw new Error("private error")
    return `from ${bot.id}`
  }
  const { turn } = await send(group, "status")
  expect(states(turn)).toEqual(["writer:unavailable", "desk:done", "scout:failed"])
  expect(JSON.stringify(turn)).not.toContain("private error")
})

test("an open turn excludes competing sends and edits, and a stale client cannot repeat it", async () => {
  const group = await create()
  const blocked = Promise.withResolvers<string>()
  groupDeps.run = () => blocked.promise
  await run("groupSend", { id: group.id, updated: group.updated, text: "hello" })
  const first = await read(group.id)
  expect(first.turn?.open).toBe(true)
  await expect(send(first.group, "second")).rejects.toThrow()
  await expect(run("groupSave", { ...first.group, name: "Other" })).rejects.toThrow()
  blocked.resolve(speak(false))
  await settle(group.id)
  await expect(send(group, "hello")).rejects.toThrow()
  const done = (await read(group.id)).group
  const changed = await run<BotGroup>("groupSave", { ...done, name: "Other", members: members.slice(1) })
  expect(changed.members.map((m) => m.id)).toEqual(["writer", "desk"])
})

test("the thread pages back, and a bot still reads what was said a dozen messages ago", async () => {
  let group = await create()
  for (let i = 0; i < 14; i++) group = (await send(group, i % 3 ? "好的" : `note-${i}`)).group
  group = (await send(group, "@Scout what was the first note?")).group
  const last = replies().at(-1)?.input ?? ""
  expect(last).toContain("note-0")
  expect(last).toContain("result from writer")
  const page = await run<{ turns: GroupTurn[] }>("groupHistory", { id: group.id, before: 10 })
  expect(page.turns).toHaveLength(8)
  expect(page.turns.map((turn) => turn.seq)).toEqual([2, 3, 4, 5, 6, 7, 8, 9])
})

test("the owner dissolves a group after confirming; its bots and their private chats stay", async () => {
  const group = await create()
  const chatted = await send(group, "hello")
  await expect(run("groupDelete", { id: group.id, updated: group.updated })).rejects.toThrow()
  const blocked = Promise.withResolvers<string>()
  groupDeps.run = () => blocked.promise
  await run("groupSend", { id: group.id, updated: chatted.group.updated, text: "again" })
  const busy = await read(group.id)
  await expect(run("groupDelete", { id: group.id, updated: busy.group.updated })).rejects.toThrow()
  blocked.resolve(speak(false))
  const done = (await settle(group.id)).group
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

test("rounds from an old client are ignored, and turns saved with rounds still read", async () => {
  const group = await create()
  const { turn } = await send(group, "@Scout @Writer pick a name", { rounds: 2 })
  expect(turn?.rounds).toBeUndefined()
  expect(turn?.replies.every((r) => r.round === undefined)).toBe(true)
  const now = (await read(group.id)).group
  await expect(send(now, "x", { rounds: 3 })).resolves.toBeTruthy()
  const legacy = join(dirname(botsDir()), "bot-groups", group.id, "1.json")
  const old = { text: "old", seq: 1, rounds: 2, pid: 1, deadline: 0 }
  const row = (id: string, round: number) => ({
    member: { ...now.members.find((m) => m.id === id) },
    state: "done",
    text: id,
    round,
  })
  writeFileSync(legacy, JSON.stringify({ ...old, replies: [row("scout", 1), row("writer", 1), row("scout", 2)] }))
  const page = await run<{ turns: GroupTurn[] }>("groupHistory", { id: group.id, before: 2 })
  expect(page.turns[0].replies.map((r) => r.round)).toEqual([1, 1, 2])
})

test("a message sent during a reply waits in a queue the owner can cancel, then goes out once, in order", async () => {
  const group = await create()
  const gates: PromiseWithResolvers<string>[] = []
  groupDeps.run = async (_, bot, input, opts) => {
    prompts.push({ id: bot.id, input, judge: !!opts.judge })
    if (opts.judge) return speak(bot.id === "scout" && !soFar(input).includes("from scout"))
    const gate = Promise.withResolvers<string>()
    gates.push(gate)
    return gate.promise
  }
  await run("groupSend", { id: group.id, updated: group.updated, text: "first" })
  for (let i = 0; i < 50 && !gates.length; i++) await setImmediate()
  const busy = await read(group.id)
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
  gates[0].resolve("from scout one")
  for (let i = 0; i < 50 && gates.length < 2; i++) await setImmediate()
  await Promise.all([read(group.id), read(group.id)])
  expect(gates).toHaveLength(2)
  expect((await turnOf(group.id))?.text).toBe("second")
  await expect(run("groupCancel", { id: group.id, queued: second.queued })).rejects.toThrow()
  gates[1].resolve("from scout two")
  for (let i = 0; i < 50 && gates.length < 3; i++) await setImmediate()
  gates[2]?.resolve("from scout three")
  await settle(group.id)
  expect(gates).toHaveLength(3)
  expect((await turnOf(group.id))?.text).toBe("fourth")
  expect(await queueOf(group.id)).toEqual([])
})

test("a queued message is held back, not sent to new members, when the group changed before it went out", async () => {
  const group = await create()
  const blocked = Promise.withResolvers<string>()
  groupDeps.run = () => blocked.promise
  await run("groupSend", { id: group.id, updated: group.updated, text: "first" })
  const busy = await read(group.id)
  await run("groupSend", { id: group.id, updated: busy.group.updated, text: "for the old members", queue: true })
  const turnFile = join(dirname(botsDir()), "bot-groups", group.id, "1.json")
  writeFileSync(turnFile, readFileSync(turnFile, "utf8").replace(/"pid":\d+/, '"pid":999999'))
  const edited = await run<BotGroup>("groupSave", {
    id: group.id,
    updated: busy.group.updated,
    name: "Brief",
    members: members.slice(1),
  })
  groupDeps.run = async (_, bot, input, opts) => {
    prompts.push({ id: bot.id, input, judge: !!opts.judge })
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
  await settle(group.id)
  expect(prompts.filter((p) => p.judge).every((p) => !p.input.includes("secret-plan-42"))).toBe(true)
  const last = replies()[0]
  expect(last?.id).toBe("writer")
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
  await send(second, "ship   it\ntoday")
  const { groups } = await run<{ groups: BotGroup[] }>("groups", {})
  expect(groups.map((g) => [g.name, g.last])).toEqual([
    ["Brief 2", "ship it today"],
    ["Brief", undefined],
  ])
})
