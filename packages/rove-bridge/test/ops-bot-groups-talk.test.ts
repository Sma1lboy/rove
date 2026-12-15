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
  for (const hello of ["大家好？", "hi everyone", "各位怎么看这个方案", "Everyone?", "All?", "everyone ready?"]) {
    const group = await create()
    prompts.length = 0
    const { turn } = await send(group, hello)
    expect(prompts.slice(0, 4).every((p) => !p.judge)).toBe(true)
    expect(states(turn)).toEqual(["desk:done", "quill:done", "scout:done", "writer:done"])
  }
  const group = await create()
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
  expect(asked.turn?.calls).toBe(5)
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
  expect(prompts[0].input).toContain("do not state your name or role, describe your work, or offer help")
})

test("first judgments run at once; one bot can be stopped while the others finish", async () => {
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
  for (let i = 0; i < 50 && held.size < 4; i++) await setImmediate()
  const busy = await read(group.id)
  expect(busy.turn?.replies.filter((r) => r.state === "pending" && r.stage === "judge")).toHaveLength(4)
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

test("a bot writes the board only when the owner asks; the block is removed, the bot is the author, and Stop writes nothing", async () => {
  const group = await create()
  verdict = (id) => ({ speak: id === "quill", why: "adds" })
  answer = (id) =>
    "Notes are drafted.\n\n```board\ntodo: Review the notes\ndecision: Ship Friday\nlink: Draft | https://example.com/d\nlink: Bad | javascript:alert(1)\nwhat: nope\n```".replace(
      "Notes",
      id,
    )
  const unasked = await send(group, "write the notes")
  expect(unasked.turn?.replies.find((r) => r.member.id === "quill")).toMatchObject({ text: "quill are drafted." })
  expect(unasked.turn?.replies.some((r) => r.board)).toBe(false)
  expect((await run<{ items: unknown[] }>("boardRead", { id: group.id })).items).toEqual([])
  expect(prompts.find((p) => !p.judge)?.input).not.toContain("```board")
  prompts.length = 0
  const { turn } = await send(group, "write the notes and put them on the board")
  expect(prompts.find((p) => !p.judge)?.input).toContain("```board")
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
  await send(group, "tick it on the board")
  expect((await run<{ items: { done?: unknown }[] }>("boardRead", { id: group.id })).items[0].done).toMatchObject({
    by: { kind: "bot" },
  })
  const late = Promise.withResolvers<string>()
  groupDeps.run = async (_, bot, input, opts) => {
    prompts.push({ id: bot.id, input, judge: !!opts.judge })
    return opts.judge ? JSON.stringify({ speak: bot.id === "quill", why: "adds" }) : late.promise
  }
  const now = await read(group.id)
  await run("groupSend", { id: group.id, updated: now.group.updated, text: "more for the board" })
  for (let i = 0; i < 100 && !prompts.some((p) => !p.judge && p.id === "quill" && p.input.includes("more for")); i++)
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
  const { turn } = await send(group, "note it on the board")
  expect(turn?.replies.find((r) => r.member.id === "desk")).toMatchObject({ state: "done", text: "", board: ["b-1"] })
  answer = () => "Like this:\n```board\npoint: example\n```\nThat is the syntax."
  await send(group, "how do I use the board?")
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

test("a reply shows as typing, with the words so far, only once its text streams; judging, queued, stopped and finished rows never do", async () => {
  const group = await create()
  const typingRows = async () =>
    (await read(group.id)).turn?.replies.filter((r) => r.typing).map((r) => `${r.member.id}:${r.state}`) ?? []
  const seen: { at: string; rows: string[] }[] = []
  const hooks: (string | undefined)[] = []
  const partials: (string | undefined)[] = []
  verdict = (id) => (id === "writer" ? { speak: true, why: "expertise", fit: 3 } : { speak: false, why: "not-mine" })
  groupDeps.run = async (_, bot, input, opts) => {
    prompts.push({ id: bot.id, input, judge: !!opts.judge })
    hooks.push(opts.judge ? (opts.onText ? "judge-with-hook" : undefined) : bot.id)
    seen.push({ at: `${bot.id}:${opts.judge ? "judge" : "before-text"}`, rows: await typingRows() })
    if (opts.judge) return JSON.stringify(verdict(bot.id, input))
    opts.onText?.("PA")
    seen.push({ at: `${bot.id}:passing`, rows: await typingRows() })
    opts.onText?.("Draft so far\n```board\npoint: x")
    seen.push({ at: `${bot.id}:after-text`, rows: await typingRows() })
    partials.push((await read(group.id)).turn?.replies.find((r) => r.typing)?.partial)
    return answer(bot.id)
  }
  const { turn } = await send(group, "how should we word the release note?")
  expect(hooks.filter((h) => h === "judge-with-hook")).toEqual([])
  expect(seen.filter((s) => !s.at.endsWith("after-text")).every((s) => s.rows.length === 0)).toBe(true)
  expect(seen.find((s) => s.at === "writer:after-text")?.rows).toEqual(["writer:pending"])
  expect(partials).toEqual(["Draft so far"])
  expect(turn?.replies.some((r) => r.typing)).toBe(false)
  expect(states(turn)).toEqual(["desk:silent", "quill:silent", "scout:silent", "writer:done"])

  seen.length = 0
  let late: ((soFar: string) => void) | undefined
  groupDeps.run = async (_, bot, input, opts) => {
    if (opts.judge) return JSON.stringify(verdict(bot.id, input))
    late = opts.onText
    return answer(bot.id)
  }
  const done = await send(group, "@desk ping")
  late?.("late words")
  expect((await read(group.id)).turn?.replies.some((r) => r.typing)).toBe(false)
  expect(states(done.turn)).toContain("desk:done")

  groupDeps.run = async (_, bot, input, opts) => {
    if (opts.judge) return JSON.stringify(verdict(bot.id, input))
    const now = await read(group.id)
    await run("groupStop", { id: group.id, seq: now.group.seq, member: `T-${bot.id}` })
    opts.onText?.("after stop")
    seen.push({ at: `${bot.id}:after-stop`, rows: await typingRows() })
    return answer(bot.id)
  }
  const stopped = await send(group, "@scout ping")
  expect(seen.map((s) => s.at)).toContain("scout:after-stop")
  expect(seen.every((s) => s.rows.length === 0)).toBe(true)
  expect(states(stopped.turn)).toContain("scout:stopped")
})

test("streamed text is read from stderr frames even when one arrives split across chunks", async () => {
  const { textWatch } = await import("@sma1lboy/rove-core/bots/group-run.ts")
  const { GROUP_TEXT_MARK } = await import("@sma1lboy/rove-core/bots/group.ts")
  const got: string[] = []
  const watch = textWatch((text) => got.push(text))
  const frame = (text: string) => `${GROUP_TEXT_MARK}${Buffer.from(text).toString("base64")}\n`
  const second = frame("你好，世界")
  watch(`warning: x\n${frame("你好")}${second.slice(0, 9)}`)
  watch(second.slice(9))
  watch("rove-group-text:bm9wZQ==\n")
  expect(got).toEqual(["你好", "你好，世界"])
})

test("an @ needs no space around it, a name at the start of the message calls that bot, and asking who knows is an open question", async () => {
  const { groupOwed, groupMembers, interrupts, wantsBoard } = await import("@sma1lboy/rove-core/bots/group.ts")
  const crew = groupMembers([
    { id: "scout", taskId: "1", name: "Scout" },
    { id: "ledger", taskId: "2", name: "Ledger" },
    { id: "wen", taskId: "3", name: "小文" },
    { id: "rev", taskId: "4", name: "Code Reviewer" },
  ])
  const owed = (text: string) => {
    const got = groupOwed(crew, { text }).map((m) => m.name)
    return got.length === crew.length ? "all" : got.join("+")
  }
  const cases: [string, string][] = [
    ["@Scout查一下", "Scout"],
    ["问下@Ledger 多少钱", "Ledger"],
    ["＠小文改一下", "小文"],
    ["@Code Reviewer 看下", "Code Reviewer"],
    ["Scout 你怎么看", "Scout"],
    ["小文，帮我改改", "小文"],
    ["Scout and Ledger, can you compare?", "Scout+Ledger"],
    ["Scout 说得对", ""],
    ["mail scout@example.com or see @Scouts", ""],
    ["@所有人 看下", "all"],
    ["@all status", "all"],
    ["麻烦大家都说一下自己的看法", "all"],
    ["每个人都说说", "all"],
    ["你们谁懂 k8s", ""],
    ["大家有没有用过 Aurora 的", ""],
    ["好的，那就这么办", ""],
    ["Scout, thanks", "Scout"],
  ]
  expect(cases.map(([text]) => [text, owed(text)])).toEqual(cases)
  expect(["等等，先别管 EKS 了", "停", "wait, not that", "先别发", "算了"].map(interrupts)).toEqual(Array(5).fill(true))
  expect(["停机时间多久", "不对称加密怎么选", "waiting on CI", "等等也行"].map(interrupts)).toEqual(
    Array(4).fill(false),
  )
  expect(["把这条记到白板", "add a todo for it", "记一下这个结论"].map(wantsBoard)).toEqual([true, true, true])
  expect(["我们现在用 RDS，值得迁吗？", "onboarding plan?"].map(wantsBoard)).toEqual([false, false])
  const group = await create()
  verdict = () => ({ speak: false, why: "not-mine", fit: 1, ask: true })
  const open = await send(group, "你们谁懂 k8s")
  expect(open.turn?.replies.filter((r) => r.state === "done")).toHaveLength(1)
  prompts.length = 0
  const quiet = await send(group, "好的，那就这么办")
  expect(prompts).toEqual([])
  expect(quiet.turn?.calls).toBe(0)
})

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
