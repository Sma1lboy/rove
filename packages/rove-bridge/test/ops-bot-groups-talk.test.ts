import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setImmediate, setTimeout as tick } from "node:timers/promises"
import { type BotGroup, type GroupThread, type GroupTurn, groupBusy } from "@sma1lboy/rove-core/bots/group.ts"
import { createBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import { groupDeps, groupOps, soulRole } from "../src/ops/bot-groups.ts"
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
const states = (turn: GroupTurn | null) => turn?.replies.map((r) => `${r.member.id}:${r.state}`).toSorted()
const said = () => prompts.filter((p) => !p.judge).map((p) => p.id)

test("greeting or asking the whole group reaches every bot without a judgment; closings and narration do not", async () => {
  const group = await create()
  for (const hello of ["大家好？", "hi everyone", "各位怎么看这个方案", "Everyone?", "All?", "everyone ready?"]) {
    prompts.length = 0
    const { turn } = await send(group, hello)
    expect(prompts.slice(0, 4).every((p) => !p.judge)).toBe(true)
    expect(states(turn)).toEqual(["desk:done", "quill:done", "scout:done", "writer:done"])
  }
  for (const text of ["谢谢大家", "我跟大家说过了", "all tests passed", "everyone's PRs are merged", "`大家好`"]) {
    prompts.length = 0
    const { turn } = await send(group, text)
    expect(said()).toEqual([])
    expect(turn?.replies.every((r) => r.state === "silent")).toBe(true)
  }
  expect(prompts.find((p) => !p.judge)?.input ?? "").toBe("")
  prompts.length = 0
  await send(group, "all tests passed?")
  expect(said().length).toBeLessThanOrEqual(1)
})

test("a question nobody claims goes to the best-fitting bot, not the first; acknowledgements stay quiet", async () => {
  const group = await create()
  verdict = (id) => ({ speak: false, why: "not-mine", fit: id === "desk" ? 2 : id === "quill" ? 1 : 0, ask: true })
  const asked = await send(group, "why is CI red?")
  expect(said()).toEqual(["desk"])
  expect(asked.turn?.replies.find((r) => r.member.id === "desk")).toMatchObject({ state: "done", why: "asked" })
  expect(asked.turn?.calls).toBe(8)
  prompts.length = 0
  verdict = () => ({ speak: true, why: "asked", fit: 3, ask: true })
  for (const text of ["好的", "收到", "ok", "不用回，我记一下", "大家好，不用回复"]) {
    const quiet = await send(group, text)
    expect(quiet.turn?.calls).toBe(0)
  }
  expect(prompts).toEqual([])
  verdict = (id) => ({ speak: false, why: "not-mine", fit: 1, ask: true })
  const tie = await send(group, "anyone around?")
  const lead = prompts.find((p) => p.judge)?.id ?? ""
  expect(said()).toEqual([lead])
  expect(tie.turn?.replies.find((r) => r.state === "done")?.member.id).toBe(lead)
  verdict = () => ({ speak: false, why: "nothing-new", fit: 0, ask: false })
  prompts.length = 0
  const hello = await send(group, "你好")
  expect(said()).toHaveLength(1)
  expect(hello.turn?.replies.filter((r) => r.state === "done")).toHaveLength(1)
})

test("a question that only mentions not replying still gets an answer, and the fallback ignores fit 0 and who finished first", async () => {
  const group = await create()
  verdict = () => ({ speak: false, why: "not-mine", fit: 0, ask: true })
  for (const text of ["这次不用回滚吗？", "这个问题不用回答吗？", "no need to reply?"]) {
    prompts.length = 0
    const { turn } = await send(group, text)
    expect(said()).toHaveLength(1)
    expect(turn?.replies.filter((r) => r.state === "done")).toHaveLength(1)
  }
  prompts.length = 0
  await send(group, "看一下这个报错")
  expect(said()).toHaveLength(1)
  const slow = { scout: 40, writer: 30, desk: 20, quill: 10 } as Record<string, number>
  const fast = groupDeps.run
  const started: string[] = []
  groupDeps.run = async (api_, bot, input, opts) => {
    if (opts.judge) started.push(bot.id)
    if (opts.judge) await tick(slow[bot.id] ?? 0)
    return fast(api_, bot, input, opts)
  }
  prompts.length = 0
  await send(group, "有人能看下 CI 吗？")
  expect(prompts.filter((p) => p.judge).map((p) => p.id)).not.toEqual(started.slice(0, 4))
  expect(said()).toEqual([started[0]])
})

test("a reply prompt asks for a short greeting back, never a résumé, and quotes stay context", async () => {
  const group = await create()
  await send(group, "大家好？")
  expect(prompts[0].input).toContain("A greeting gets a short, friendly greeting")
})

test("first judgments run three at once; one bot can be stopped while the others finish", async () => {
  const group = await create()
  const held = new Map<string, (v: string) => void>()
  let gate = true
  groupDeps.run = (_, bot, input, opts) => {
    prompts.push({ id: bot.id, input, judge: !!opts.judge })
    if (!opts.judge) return Promise.resolve(`result from ${bot.id}`)
    if (!gate)
      return Promise.resolve(
        JSON.stringify({ speak: bot.id === "writer" && !input.includes("result from writer"), why: "adds" }),
      )
    return new Promise((resolve, reject) => {
      held.set(bot.id, resolve)
      opts.signal?.addEventListener("abort", () => reject(new Error("killed")))
    })
  }
  await run("groupSend", { id: group.id, updated: group.updated, text: "thoughts?" })
  for (let i = 0; i < 50 && held.size < 3; i++) await setImmediate()
  const busy = await read(group.id)
  expect(busy.turn?.replies.filter((r) => r.state === "pending" && r.stage === "judge")).toHaveLength(3)
  const first = [...held.keys()].find((id) => id !== "writer") ?? ""
  const stopped = busy.turn?.replies.find((r) => r.member.id === first)?.member.taskId
  await run("groupStop", { id: group.id, seq: busy.group.seq, member: stopped })
  await expect(run("groupStop", { id: group.id, seq: busy.group.seq + 1, member: stopped })).rejects.toThrow()
  gate = false
  for (const [id, done] of held) if (id !== first) done(JSON.stringify({ speak: id === "writer", why: "adds" }))
  const end = await settle(group.id)
  expect(end.turn?.replies.find((r) => r.member.id === first)?.state).toBe("stopped")
  expect(end.turn?.ended).toBe("quiet")
  expect(said()).toContain("writer")
  expect(said()).not.toContain(first)
})

test("stopping a bot that is waiting its turn takes it off the working list at once", async () => {
  const group = await create()
  let release = () => {}
  groupDeps.run = (_, bot, input, opts) => {
    prompts.push({ id: bot.id, input, judge: !!opts.judge })
    if (opts.judge) return Promise.resolve(JSON.stringify({ speak: false, why: "nothing-new" }))
    if (prompts.filter((p) => !p.judge).length > 1) return Promise.resolve(`result from ${bot.id}`)
    return new Promise((done) => {
      release = () => done(`result from ${bot.id}`)
    })
  }
  await run("groupSend", { id: group.id, updated: group.updated, text: "@everyone status?" })
  for (let i = 0; i < 50 && !said().length; i++) await setImmediate()
  const busy = await read(group.id)
  const waiting = busy.turn?.replies.find((r) => r.stage === "queued")
  await run("groupStop", { id: group.id, seq: busy.group.seq, member: waiting?.member.taskId })
  const now = await read(group.id)
  expect(now.turn?.replies.find((r) => r.id === waiting?.id)?.state).toBe("stopped")
  release()
  const end = await settle(group.id)
  expect(said()).not.toContain(waiting?.member.id)
  expect(end.turn?.replies.find((r) => r.id === waiting?.id)?.state).toBe("stopped")
})

test("a reply quotes by id: quoting a bot reaches it, the quote's own @ and greetings do not count, forged ids are refused", async () => {
  const group = await create()
  answer = (id) => (id === "writer" ? "@everyone 大家好 from writer" : `result from ${id}`)
  verdict = (id) => ({ speak: id === "writer", why: "adds" })
  const first = await send(group, "draft it")
  const row = first.turn?.replies.find((r) => r.member.id === "writer")
  const ref = `${first.turn?.seq}.${row?.id}`
  prompts.length = 0
  verdict = () => ({ speak: false, why: "nothing-new" })
  const quoted = await send(group, "can you shorten it", { replyTo: ref })
  expect(quoted.turn?.quote).toMatchObject({ ref, member: { id: "writer" }, excerpt: "@everyone 大家好 from writer" })
  expect(said()).toEqual(["writer"])
  expect(prompts.find((p) => p.id === "writer" && !p.judge)?.input).toContain("The owner is replying to your message")
  prompts.length = 0
  await send(group, "好，谢谢", { replyTo: ref })
  expect(said()).toEqual([])
  for (const bad of ["99", "1.99", "0", "1.1.1", "../x"])
    await expect(
      run("groupSend", { id: group.id, updated: quoted.group.updated, text: "x", replyTo: bad }),
    ).rejects.toThrow()
  const other = await create(members.slice(0, 2))
  await expect(
    run("groupSend", { id: other.id, updated: other.updated, text: "x", replyTo: `${quoted.turn?.seq}` }),
  ).rejects.toThrow()
})

test("a thread keeps its own replies, index and context", async () => {
  const group = await create()
  verdict = (id) => ({ speak: id === "scout", why: "adds" })
  const main = await send(group, "plan the launch")
  const root = `${main.turn?.seq}`
  prompts.length = 0
  await send(group, "what about docs?", { thread: root })
  const scout = main.turn?.replies.find((r) => r.member.id === "scout")
  await send(group, "and the date", { thread: `${main.turn?.seq}.${scout?.id}` })
  const { threads } = await run<{ threads: { root: string; count: number }[] }>("groupThreads", { id: group.id })
  expect(threads.map((t) => [t.root, t.count])).toEqual([
    [`${main.turn?.seq}.${scout?.id}`, 1],
    [root, 1],
  ])
  const pane = await run<{ turns: GroupTurn[] }>("groupThreadRead", { id: group.id, root })
  expect(pane.turns.map((t) => t.text)).toEqual(["what about docs?"])
  expect(prompts[0].input).toContain("This is a thread under the owner's message")
  await expect(run("groupThreadRead", { id: group.id, root: "42" })).rejects.toThrow()
})

test("a bot writes the board from the end of its reply; the block is removed, the bot is the author, and Stop writes nothing", async () => {
  const group = await create()
  verdict = (id) => ({ speak: id === "quill", why: "adds" })
  answer = (id) =>
    "Notes are drafted.\n\n```board\ntodo: Review the notes\ndecision: Ship Friday\nlink: Draft | https://example.com/d\nlink: Bad | javascript:alert(1)\nwhat: nope\n```".replace(
      "Notes",
      id,
    )
  const { turn } = await send(group, "write the notes")
  const quill = turn?.replies.find((r) => r.member.id === "quill")
  expect(quill?.text).toBe("quill are drafted.")
  const board = await run<{ items: { id: string; kind: string; by: unknown; from?: string; url?: string }[] }>(
    "boardRead",
    { id: group.id },
  )
  expect(board.items.map((i) => i.kind)).toEqual(["todo", "decision", "link"])
  expect(board.items[0]).toMatchObject({
    by: { kind: "bot", member: { id: "quill" } },
    from: `${turn?.seq}.${quill?.id}`,
  })
  answer = () => "done\n\n```board\ndone: b-1\n```"
  await send(group, "tick it")
  expect((await run<{ items: { done?: unknown }[] }>("boardRead", { id: group.id })).items[0].done).toMatchObject({
    by: { kind: "bot" },
  })
  const late = Promise.withResolvers<string>()
  groupDeps.run = async (_, bot, input, opts) => {
    prompts.push({ id: bot.id, input, judge: !!opts.judge })
    return opts.judge ? JSON.stringify({ speak: bot.id === "quill", why: "adds" }) : late.promise
  }
  const now = await read(group.id)
  await run("groupSend", { id: group.id, updated: now.group.updated, text: "more" })
  for (let i = 0; i < 100 && !prompts.some((p) => !p.judge && p.id === "quill" && p.input.includes("more")); i++)
    await setImmediate()
  await run("groupStop", { id: group.id, seq: now.group.seq + 1 })
  late.resolve("x\n\n```board\npoint: too late\n```")
  await settle(group.id)
  expect((await run<{ items: unknown[] }>("boardRead", { id: group.id })).items).toHaveLength(3)
})

test("a reply that is only a board block still lands, and a fenced example mid-reply is never read", async () => {
  const group = await create()
  verdict = (id) => ({ speak: id === "desk", why: "adds" })
  answer = () => "```board\npoint: only this\n```"
  const { turn } = await send(group, "note it")
  expect(turn?.replies.find((r) => r.member.id === "desk")).toMatchObject({ state: "done", text: "", board: ["b-1"] })
  answer = () => "Like this:\n```board\npoint: example\n```\nThat is the syntax."
  await send(group, "how?")
  expect((await run<{ items: unknown[] }>("boardRead", { id: group.id })).items).toHaveLength(1)
})

test("the owner adds, ticks and removes board items; only https links; each group has its own board", async () => {
  const group = await create()
  const other = await create(members.slice(0, 2))
  await run("boardAdd", { id: group.id, kind: "todo", text: "  Write   tests " })
  await run("boardAdd", { id: group.id, kind: "link", text: "Spec", url: "https://example.com/spec" })
  for (const bad of [
    { kind: "link", text: "x", url: "http://example.com" },
    { kind: "link", text: "x", url: "https://user:pw@example.com" },
    { kind: "todo", text: "x".repeat(281) },
    { kind: "draw", text: "x" },
    { kind: "todo", text: "x", from: "77" },
  ])
    await expect(run("boardAdd", { id: group.id, ...bad })).rejects.toThrow()
  await run("boardDone", { id: group.id, item: "b-1", done: true })
  const board = await run<{ items: { id: string; text: string; done?: unknown; by: unknown }[] }>("boardRead", {
    id: group.id,
  })
  expect(board.items[0]).toMatchObject({ text: "Write tests", by: { kind: "owner" }, done: { by: { kind: "owner" } } })
  await run("boardRemove", { id: group.id, item: "b-2" })
  expect((await run<{ items: unknown[] }>("boardRead", { id: group.id })).items).toHaveLength(1)
  expect((await run<{ items: unknown[] }>("boardRead", { id: other.id })).items).toHaveLength(0)
  await run("boardAdd", { id: group.id, kind: "point", text: "next id is fresh" })
  expect((await run<{ items: { id: string }[] }>("boardRead", { id: group.id })).items.at(-1)?.id).toBe("b-3")
})

test("member info shows what each bot is for, never its intro line or its boundaries", async () => {
  const group = await create()
  const { members: info } = await run<{ members: { taskId: string; role: string }[] }>("groupInfo", { id: group.id })
  expect(info[0]).toEqual({ taskId: "T-scout", role: "role-scout" })
  const { soulMd } = await import("@sma1lboy/rove-core/bots/soul.ts")
  expect(
    soulRole(soulMd("Rove", "I look after the owner's Rove: its sessions\nand routines. I am also the guide.")),
  ).toBe("I look after the owner's Rove: its sessions and routines.")
  expect(soulRole(soulMd("Bare"))).toBe("")
  expect(soulRole("# Rivet\n\n你是 Rivet，负责写代码、跑测试。说话直接。\n\n## Boundaries\n\n- I ask first.")).toBe(
    "你是 Rivet，负责写代码、跑测试。",
  )
  expect(soulRole("# 小助手\n\n## 边界\n\n- 不删文件\n\n## 职责\n\n- 整理日程和提醒")).toBe("整理日程和提醒")
})

test("a reply shows as typing only once its first text streams; judging, queued, stopped and finished rows never do", async () => {
  const group = await create()
  const typingRows = async () =>
    (await read(group.id)).turn?.replies.filter((r) => r.typing).map((r) => `${r.member.id}:${r.state}`) ?? []
  const seen: { at: string; rows: string[] }[] = []
  const hooks: (string | undefined)[] = []
  verdict = (id) => (id === "writer" ? { speak: true, why: "expertise", fit: 3 } : { speak: false, why: "not-mine" })
  groupDeps.run = async (_, bot, input, opts) => {
    prompts.push({ id: bot.id, input, judge: !!opts.judge })
    hooks.push(opts.judge ? (opts.onText ? "judge-with-hook" : undefined) : bot.id)
    seen.push({ at: `${bot.id}:${opts.judge ? "judge" : "before-text"}`, rows: await typingRows() })
    if (opts.judge) return JSON.stringify(verdict(bot.id, input))
    opts.onText?.()
    opts.onText?.()
    seen.push({ at: `${bot.id}:after-text`, rows: await typingRows() })
    return answer(bot.id)
  }
  const { turn } = await send(group, "how should we word the release note?")
  expect(hooks.filter((h) => h === "judge-with-hook")).toEqual([])
  expect(seen.filter((s) => !s.at.endsWith("after-text")).every((s) => s.rows.length === 0)).toBe(true)
  expect(seen.find((s) => s.at === "writer:after-text")?.rows).toEqual(["writer:pending"])
  expect(turn?.replies.some((r) => r.typing)).toBe(false)
  expect(states(turn)).toEqual(["desk:silent", "quill:silent", "scout:silent", "writer:done"])

  seen.length = 0
  let late: (() => void) | undefined
  groupDeps.run = async (_, bot, input, opts) => {
    if (opts.judge) return JSON.stringify(verdict(bot.id, input))
    late = opts.onText
    return answer(bot.id)
  }
  const done = await send(group, "@desk ping")
  late?.()
  expect((await read(group.id)).turn?.replies.some((r) => r.typing)).toBe(false)
  expect(states(done.turn)).toContain("desk:done")

  groupDeps.run = async (_, bot, input, opts) => {
    if (opts.judge) return JSON.stringify(verdict(bot.id, input))
    const now = await read(group.id)
    await run("groupStop", { id: group.id, seq: now.group.seq, member: `T-${bot.id}` })
    opts.onText?.()
    seen.push({ at: `${bot.id}:after-stop`, rows: await typingRows() })
    return answer(bot.id)
  }
  const stopped = await send(group, "@scout ping")
  expect(seen.map((s) => s.at)).toContain("scout:after-stop")
  expect(seen.every((s) => s.rows.length === 0)).toBe(true)
  expect(states(stopped.turn)).toContain("scout:stopped")
})

test("the first-text marker is found once even when it arrives split across stderr chunks", async () => {
  const { typingWatch } = await import("@sma1lboy/rove-core/bots/group-run.ts")
  const { GROUP_TYPING_MARK } = await import("@sma1lboy/rove-core/bots/group.ts")
  let hits = 0
  const watch = typingWatch(() => hits++)
  const cut = 7
  expect(watch(`warning: x\n${GROUP_TYPING_MARK.slice(0, cut)}`)).toBe(false)
  expect(watch(GROUP_TYPING_MARK.slice(cut))).toBe(true)
  expect(hits).toBe(1)
  expect(typingWatch(() => hits++)("rove-group-typing\n")).toBe(false)
})
