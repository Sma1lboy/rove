import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { searchGroup } from "@sma1lboy/rove-core/bots/group-search.ts"
import { dissolveGroup, groupDir, saveGroup } from "@sma1lboy/rove-core/bots/group-store.ts"
import {
  type BotGroup,
  type GroupAround,
  type GroupFound,
  type GroupHit,
  type GroupReply,
  groupMembers,
} from "@sma1lboy/rove-core/bots/group.ts"
import { AREA_OPS } from "../src/ops/index.ts"
import { fakeApi } from "./task-ops-harness.ts"

const home = process.env.ROVE_HOME_DIR
const members = groupMembers([
  { id: "rivet", taskId: "T-rivet", name: "Rivet" },
  { id: "rove", taskId: "T-rove", name: "Rove" },
])
const [rivet, rove] = members as [(typeof members)[number], (typeof members)[number]]

beforeEach(() => {
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-bot-find-"))
})

afterEach(() => {
  const fixture = process.env.ROVE_HOME_DIR
  if (fixture?.startsWith(join(tmpdir(), "rove-bot-find-"))) rmSync(fixture, { recursive: true, force: true })
  if (home === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = home
})

const run = <T>(op: string, args: Record<string, unknown>) => {
  const spec = AREA_OPS[`bots.${op}`]
  if (!spec) throw new Error(`no op ${op}`)
  return spec.run(args, { api: fakeApi({}).api } as never) as Promise<T>
}

async function searchAll(id: string, q: string) {
  const hits: GroupHit[] = []
  let unread = 0
  let before: number | undefined
  let last: GroupFound | undefined
  for (;;) {
    const page: GroupFound = await run<GroupFound>("groupSearch", { id, q, ...(before !== undefined && { before }) })
    if (before !== undefined) expect(page.reached).toBeLessThan(before)
    hits.push(...page.hits)
    unread += page.unread ?? 0
    last = page
    if (page.next === undefined) break
    expect(page.next).toBe(page.reached)
    before = page.next
  }
  expect(new Set(hits.map((hit) => hit.ref)).size).toBe(hits.length)
  return { hits, unread, reached: last.reached }
}

type Said = { text: string; replies?: Partial<GroupReply>[]; thread?: string }

function group(name: string, turns: readonly Said[]): BotGroup {
  const made = saveGroup(name, members)
  const dir = groupDir(made.id)
  const threads: Record<string, { seqs: number[]; at: number }> = {}
  turns.forEach((turn, i) => {
    const seq = i + 1
    const at = 1_700_000_000_000 + seq * 60_000
    const replies = (turn.replies ?? []).map((row, n) => ({
      id: n + 1,
      member: rivet,
      state: "done",
      at: at + n + 1,
      ...row,
    }))
    const saved = {
      text: turn.text,
      seq,
      at,
      ended: "quiet",
      pid: 1,
      deadline: 0,
      replies,
      ...(turn.thread && { thread: turn.thread }),
    }
    writeFileSync(join(dir, `${seq}.json`), JSON.stringify(saved))
    if (turn.thread) threads[turn.thread] = { seqs: [...(threads[turn.thread]?.seqs ?? []), seq], at }
  })
  writeFileSync(join(dir, "threads.json"), JSON.stringify(threads))
  const next = { ...made, seq: turns.length }
  writeFileSync(join(dir, "group.json"), JSON.stringify(next))
  return next
}

const filler = (n: number): Said[] =>
  Array.from({ length: n }, (_, i) => ({ text: `question ${i}`, replies: [{ text: `nothing new on step ${i}` }] }))

test("searching a group finds the owner's and the bots' own words, in the main chat and in threads, and nothing else", async () => {
  const here = group("Launch", [
    { text: "编号 QA-77 的用例还没跑", replies: [{ text: "Ticket OPS-1207 tracks the renewal." }] },
    { text: "what broke?", replies: [{ text: "half a sente", state: "interrupted", partial: "SECRETPARTIAL" }] },
    { text: "anything else", replies: [{ state: "failed" }, { state: "silent", why: "nothing-new", member: rove }] },
    {
      text: "in the thread: 灰度比例先开到百分之五",
      thread: "1.1",
      replies: [{ text: "Agreed, ops-1207 first.", member: rove }],
    },
  ])
  const other = group("Other room", [{ text: "OTHERROOM only", replies: [{ text: "QA-77 is ours too" }] }])
  const find = (q: string, id = here.id) => searchAll(id, q).then((got) => got.hits)

  expect((await find("qa-77")).map((hit) => hit.ref)).toEqual(["1"])
  expect(await find("ops-1207")).toMatchObject([
    { ref: "4.1", thread: "1.1", member: { name: "Rove" }, text: "Agreed, ops-1207 first." },
    { ref: "1.1", member: { name: "Rivet" }, text: "Ticket OPS-1207 tracks the renewal." },
  ])
  expect((await find("百分之五")).map((hit) => [hit.ref, hit.thread])).toEqual([["4", "1.1"]])
  expect((await find("tracks  TICKET")).map((hit) => hit.ref)).toEqual(["1.1"])
  for (const hidden of ["SECRETPARTIAL", "half a sente", "nothing-new", "OTHERROOM", "interrupted", "T-rivet"])
    expect(await find(hidden)).toEqual([])
  expect((await find("QA-77", other.id)).map((hit) => hit.ref)).toEqual(["1.1"])

  dissolveGroup(other.id, other.updated)
  await expect(find("QA-77", other.id)).rejects.toThrow()
  await expect(run("groupSearch", { id: here.id, q: "   " })).rejects.toThrow()
})

test("a word said many times lists every message once, newest first, and a scan that stops early says where instead of saying there is nothing more", async () => {
  const turns = filler(70)
  for (const at of [2, 30, 31, 66])
    turns[at] = { text: `about 幂等 again ${at}`, replies: [{ text: "幂等，幂等，还是幂等" }] }
  const here = group("Long", turns)

  const all = await searchAll(here.id, "幂等")
  expect(all.hits.map((hit) => hit.ref)).toEqual(["67.1", "67", "32.1", "32", "31.1", "31", "3.1", "3"])
  expect(all.hits[0]).toMatchObject({ count: 3 })
  expect(all).toMatchObject({ unread: 0, reached: 1 })

  const plain = Array.from({ length: 70 }, (_, i) => 70 - i)
    .filter((seq) => ![3, 31, 32, 67].includes(seq))
    .map((seq) => `${seq}.1`)
  const many = searchGroup(here.id, "nothing new", undefined, Number.POSITIVE_INFINITY)
  expect(many.hits.map((hit) => hit.ref)).toEqual(plain.slice(0, 20))
  expect(many.next).toBe(many.reached)
  const rest = searchGroup(here.id, "nothing new", many.next, Number.POSITIVE_INFINITY)
  expect(rest.hits.map((hit) => hit.ref)).toEqual(plain.slice(20, 40))
  expect((await searchAll(here.id, "nothing new")).hits.map((hit) => hit.ref)).toEqual(plain)

  const seen: string[] = []
  let pages = 0
  for (let before: number | undefined; ; pages++) {
    const page = searchGroup(here.id, "幂等", before, -1)
    seen.push(...page.hits.map((hit) => hit.ref))
    if (!page.next) break
    expect(page.reached).toBe(page.next)
    before = page.next
  }
  expect(pages).toBe(69)
  expect(seen).toEqual(all.hits.map((hit) => hit.ref))
})

test("the turns around an old message come back without loading what lies between, and a thread message names its thread", async () => {
  const turns = filler(60)
  turns[20] = { text: "the one to find", replies: [{ text: "found me" }] }
  turns[22] = { text: "a thread reply", thread: "21.1", replies: [{ text: "inside the thread" }] }
  const here = group("Deep", turns)
  const around = (args: Record<string, unknown>) => run<GroupAround>("groupAround", { id: here.id, ...args })

  const got = await around({ ref: "21.1" })
  expect(got.turns.map((turn) => turn.seq)).toEqual([15, 16, 17, 18, 19, 20, 21, 22, 24, 25, 26, 27, 28])
  expect(got).toMatchObject({ older: true, newer: true })
  expect(await around({ ref: "23.1" })).toMatchObject({ thread: "21.1", turns: [] })
  await expect(around({ ref: "999" })).rejects.toThrow()
  await expect(around({ ref: "1.9" })).rejects.toThrow()

  const up = await around({ before: 15 })
  expect(up.turns.map((turn) => turn.seq)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14])
  expect((await around({ before: 3 })).older).toBe(false)
  const down = await around({ after: 52 })
  expect(down.turns.map((turn) => turn.seq)).toEqual([53, 54, 55, 56, 57, 58, 59, 60])
  expect(down.newer).toBe(false)

  const last = await around({ ref: "60.1" })
  expect(last.turns.map((turn) => turn.seq)).toEqual([54, 55, 56, 57, 58, 59, 60])
  expect(last).toMatchObject({ older: true, newer: false })
  expect(await around({ after: 60 })).toMatchObject({ turns: [], newer: false })
  const start = await around({ ref: "1" })
  expect(start.turns.map((turn) => turn.seq)).toEqual([1, 2, 3, 4, 5, 6, 7])
  expect(start).toMatchObject({ older: false, newer: true })
  expect(await around({ before: 1 })).toMatchObject({ turns: [], older: false })
})

test("history that cannot be read is counted, never passed off as searched", async () => {
  const turns = filler(30)
  turns[4] = { text: "needle early" }
  turns[25] = { text: "needle late" }
  const here = group("Torn", turns)
  writeFileSync(join(groupDir(here.id), "5.json"), "{ not json")
  rmSync(join(groupDir(here.id), "12.json"))

  const got = await searchAll(here.id, "needle")
  expect(got.hits.map((hit) => hit.ref)).toEqual(["26"])
  expect(got).toMatchObject({ unread: 2, reached: 1 })
  const near = await run<GroupAround>("groupAround", { id: here.id, ref: "8" })
  expect(near.turns.map((turn) => turn.seq)).toEqual([1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 13, 14, 15])
})

test("a long thread is read a page at a time from either side of a reply, without what lies between", async () => {
  const turns: Said[] = [{ text: "root", replies: [{ text: "the thread starts here" }] }]
  for (let i = 0; i < 100; i++) turns.push({ text: `aside ${i}`, thread: "1.1", replies: [{ text: `reply ${i}` }] })
  const here = group("Long", turns)
  const read = (args: Record<string, unknown>) =>
    run<{ turns: { seq: number }[] }>("groupThreadRead", { id: here.id, root: "1.1", ...args })

  const near = (await read({ before: 60 + 15 })).turns.map((turn) => turn.seq)
  expect(near).toHaveLength(30)
  expect([near[0], near.at(-1)]).toEqual([45, 74])
  const later = (await read({ after: 74 })).turns.map((turn) => turn.seq)
  expect([later[0], later.at(-1), later.length]).toEqual([75, 101, 27])
  expect((await read({ after: 101 })).turns).toEqual([])
  expect((await read({})).turns.map((turn) => turn.seq).at(-1)).toBe(101)
})
