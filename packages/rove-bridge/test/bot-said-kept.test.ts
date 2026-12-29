import { expect, test } from "bun:test"
import { BOT_CHECKIN, BOT_QUIET } from "@sma1lboy/rove-core/bots/store.ts"
import { type LineStore, type Tail, type TailMessage, withBotSaid } from "../src/feeds/bot-lines.ts"
import type { TaskRow, TasksPayload } from "../src/transport/protocol.ts"

const user = (text: string): TailMessage => ({ role: "user", blocks: [{ type: "text", text }] })
const bot = (text: string): TailMessage => ({ role: "assistant", blocks: [{ type: "text", text }] })
const tool: TailMessage = { role: "assistant", blocks: [{ type: "tool_call" }] }
const forward = (text: string): TailMessage => ({
  role: "user",
  via: { connector: "inbox", sender: "Webhooks", owner: false, text },
  blocks: [{ type: "text", text: "[Rove inbox ch-1 0a1b]" }],
})
const hiddenTail = [user(`${BOT_CHECKIN}look`), tool, bot(BOT_QUIET), user(`${BOT_CHECKIN}look`), tool, bot(BOT_QUIET)]
const row = (since: number, kind = "idle") =>
  ({ id: "B1", connector: "bot", rowStatus: { kind, since }, engine: { id: "claude", name: "Claude" } }) as TaskRow
const payload = (tasks: TaskRow[]): TasksPayload => ({ tasks, attention: [], gates: [] })

function memory(): LineStore & { saved: Record<string, unknown> } {
  const box = { saved: {} as Record<string, unknown> }
  return Object.assign(box, {
    load: () => structuredClone(box.saved) as never,
    save: (lines: Record<string, unknown>) => {
      box.saved = structuredClone(lines)
    },
  })
}

function rig(store: LineStore, tab: { id: string; sessionId?: string } | undefined, recheckMs = 60_000) {
  const s = { rows: [row(10)], tab, reads: [] as string[], answers: [] as ((t: Tail | null) => void)[] }
  const read = withBotSaid(
    async () => payload(s.rows),
    (_id, _tab, older) => {
      s.reads.push(older ?? "tail")
      return new Promise((resolve) => s.answers.push(resolve))
    },
    async () => s.tab,
    () => {},
    { store, recheckMs },
  )
  const said = async () => (await read()).tasks[0]?.botSaid
  const answer = async (t: Tail | null) => {
    const deadline = Date.now() + 2000
    while (s.answers.length === 0 && Date.now() < deadline) await Bun.sleep(1)
    expect(s.answers.length).toBeGreaterThan(0)
    s.answers.shift()?.(t)
    for (let i = 0; i < 5; i++) await Bun.sleep(0)
  }
  return { s, read, said, answer }
}

test("a tail of only check-ins, tools and [quiet] keeps the last visible line, without a fresh dot", async () => {
  const { s, read, said, answer } = rig(memory(), { id: "tab-1", sessionId: "s1" })
  await read()
  await answer({ session: "s1", messages: [user("hi"), bot("Deploy is green.")] })
  expect(await said()).toEqual({ text: "Deploy is green.", fresh: true })
  s.rows = [row(20, "unseen")]
  await read()
  await Bun.sleep(0)
  expect(await said()).toEqual({ text: "Deploy is green." })
  await answer({ session: "s1", messages: hiddenTail, older: "c0" })
  await answer({ session: "s1", messages: [user("hi"), bot("Deploy is green.")] })
  expect(await said()).toEqual({ text: "Deploy is green.", quiet: true })
  s.rows = [row(30, "unseen")]
  await read()
  await answer({ session: "s1", messages: [...hiddenTail.slice(0, 4), forward("build 42 failed"), bot(BOT_QUIET)] })
  expect(await said()).toEqual({ text: "build 42 failed" })
  s.rows = [row(40)]
  await read()
  await answer({ session: "s1", messages: [user("and now?"), bot("Newer reply")] })
  expect(await said()).toEqual({ text: "Newer reply", fresh: true })
  expect(s.reads).toEqual(["tail", "tail", "c0", "tail", "tail"])
})

test("a hidden tail pages back by its older cursor, even past a short page, and a kept line never hides a newer one", async () => {
  const { s, read, said, answer } = rig(memory(), { id: "tab-1", sessionId: "s1" })
  await read()
  await answer({ session: "s1", messages: [user("hi"), bot("A, the older line")] })
  s.rows = [row(20)]
  await read()
  await answer({ session: "s1", messages: hiddenTail, older: "c1" })
  await answer({ session: "s1", messages: [tool, tool], older: "c2" })
  await answer({ session: "s1", messages: [bot("A, the older line"), bot("B, the newer line"), tool], older: "c3" })
  expect(s.reads).toEqual(["tail", "tail", "c1", "c2"])
  expect(await said()).toEqual({ text: "B, the newer line", quiet: true })

  s.rows = [row(30)]
  await read()
  await answer({ session: "s1", messages: hiddenTail, older: "d1" })
  for (const older of ["d2", "d3", "d4"]) await answer({ session: "s1", messages: hiddenTail, older })
  expect(s.reads.slice(4)).toEqual(["tail", "d1", "d2", "d3"])
  expect(await said()).toEqual({ text: "B, the newer line", quiet: true })
})

test("pages read back are judged as one window: a check-in and [quiet] on a middle page count", async () => {
  const { s, read, said, answer } = rig(memory(), { id: "tab-1", sessionId: "s1" })
  await read()
  await answer({ session: "s1", messages: [tool, tool, tool, tool, tool, tool], older: "c1" })
  await answer({ session: "s1", messages: [user(`${BOT_CHECKIN}look`), bot(BOT_QUIET)], older: "c2" })
  await answer({ session: "s1", messages: [user("hi"), bot("An older answer")] })
  expect(s.reads).toEqual(["tail", "c1", "c2"])
  expect(await said()).toEqual({ text: "An older answer", quiet: true })
})

test("a line found further back stays fresh when nothing newer was asked; no visible line in the whole history stays empty", async () => {
  const { said, read, answer } = rig(memory(), { id: "tab-1", sessionId: "s1" })
  await read()
  await answer({ session: "s1", messages: [tool, tool, tool, tool, tool, tool], older: "c1" })
  await answer({ session: "s1", messages: [user("hi"), bot("Long answer before its tool calls")] })
  expect(await said()).toEqual({ text: "Long answer before its tool calls", fresh: true })
  const empty = rig(memory(), { id: "tab-1", sessionId: "s1" })
  await empty.read()
  await empty.answer({ session: "s1", messages: [bot(BOT_QUIET)] })
  expect(empty.s.reads).toEqual(["tail"])
  expect(await empty.said()).toBeUndefined()
})

test("after a restart the kept line comes back only for the same session, never across /clear or without one", async () => {
  const store = memory()
  const first = rig(store, { id: "tab-1", sessionId: "s1" })
  await first.read()
  await first.answer({ session: "s1", messages: [user("hi"), bot("Kept across restarts")] })

  const same = rig(store, { id: "tab-1", sessionId: "s1" })
  await same.read()
  for (let i = 0; i < 5; i++) await Bun.sleep(0)
  expect(await same.said()).toEqual({ text: "Kept across restarts" })

  const unknown = rig(store, { id: "tab-1" })
  await unknown.read()
  for (let i = 0; i < 5; i++) await Bun.sleep(0)
  expect(await unknown.said()).toBeUndefined()

  const cleared = rig(store, { id: "tab-1", sessionId: "s2" })
  await cleared.read()
  for (let i = 0; i < 5; i++) await Bun.sleep(0)
  expect(await cleared.said()).toBeUndefined()
  await cleared.answer({ session: "s2", messages: [] })
  expect(await cleared.said()).toBeUndefined()
  expect(store.saved).toEqual({})
})

test("an emptied history clears the line even with one kept", async () => {
  const store = memory()
  const { s, read, said, answer } = rig(store, { id: "tab-1", sessionId: "s1" })
  await read()
  await answer({ session: "s1", messages: [user("hi"), bot("Soon gone")] })
  s.rows = [row(20)]
  await read()
  await answer({ session: "s1", messages: [] })
  expect(await said()).toBeUndefined()
  expect(store.saved).toEqual({})
})

test("a reply written after the preview read still shows up", async () => {
  const { s, read, said, answer } = rig(memory(), { id: "tab-1", sessionId: "s1" }, 0)
  await read()
  await answer({ session: "s1", messages: [user("hi")] })
  expect(await said()).toEqual({ text: "hi", from: "you" })
  await answer({ session: "s1", messages: [user("hi"), bot("Landed late")] })
  expect(await said()).toEqual({ text: "Landed late", fresh: true })
  expect(s.reads).toEqual(["tail", "tail"])
})

test("a later reply that is only a reaction marker leaves the line and its unread state", async () => {
  const { s, read, said, answer } = rig(memory(), { id: "tab-1", sessionId: "s1" })
  await read()
  await answer({ session: "s1", messages: [user("hi"), bot("Deploy is green.")] })
  s.rows = [row(20)]
  await read()
  await answer({ session: "s1", messages: [user("hi"), bot("Deploy is green."), bot("[react 👌]")] })
  expect(await said()).toEqual({ text: "Deploy is green.", fresh: true })
})
