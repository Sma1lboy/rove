import { expect, test } from "bun:test"
import { BOT_CHECKIN, BOT_QUIET, BOT_WAKE } from "@sma1lboy/rove-core/bots/store.ts"
import { type Tail, type TailMessage, botSaidOf, withBotSaid } from "../src/feeds/bot-lines.ts"
import type { TaskRow, TasksPayload } from "../src/transport/protocol.ts"

const user = (text: string): TailMessage => ({ role: "user", blocks: [{ type: "text", text }] })
const bot = (text: string): TailMessage => ({ role: "assistant", blocks: [{ type: "text", text }] })
const tool: TailMessage = { role: "assistant", blocks: [{ type: "tool_call" }] }

test("a bot's line is the last thing either side visibly said; only its own new reply is fresh", () => {
  expect(botSaidOf([user("hi"), bot("Hello\n\n  there"), tool])).toEqual({ text: "Hello there", fresh: true })
  expect(botSaidOf([user("hi"), bot("Hello"), user("and?")])).toEqual({ text: "and?", from: "you" })
  expect(botSaidOf([user("hi"), bot("Hello"), user(`${BOT_CHECKIN}look around`), bot(BOT_QUIET)])).toEqual({
    text: "Hello",
    quiet: true,
  })
  expect(botSaidOf([user(`${BOT_CHECKIN}x`), bot("The deploy is red.")])).toEqual({
    text: "The deploy is red.",
    fresh: true,
    quiet: true,
  })
  expect(botSaidOf([user(`${BOT_WAKE}x`)])).toEqual({ quiet: true })
  for (const notice of [
    "[ROVE PEER] from task T1\nsecret",
    "<task-notification><summary>x</summary></task-notification>",
  ])
    expect(botSaidOf([bot("Hello"), user(notice)])).toEqual({ text: "Hello" })
  const via = (v: object): TailMessage => ({ role: "user", via: v, blocks: [{ type: "text", text: "wrapped" }] })
  expect(botSaidOf([bot("Hello"), via({ text: "build is red", sender: "Webhooks", owner: false })])).toEqual({
    text: "build is red",
  })
  expect(botSaidOf([bot("Hello"), via({ text: "from my phone", owner: true })])).toEqual({
    text: "from my phone",
    from: "you",
  })
  expect(botSaidOf([bot("Hello"), via({ sender: "x" }), bot(BOT_QUIET)])).toEqual({ text: "Hello" })
  expect(botSaidOf([bot("Hello"), user("[Rove inbox ch-1 0a1b2c3d-4e5f]\n\nraw"), bot(BOT_QUIET)])).toEqual({
    text: "Hello",
  })
  expect(botSaidOf([])).toEqual({})
  const long = botSaidOf([bot(`${"x".repeat(198)}👩‍👩‍👧‍👦 after`)]).text ?? ""
  expect(long.endsWith("x👩‍👩‍👧‍👦…")).toBe(true)
})

test("a reaction marker is never the bot's line, and a marker alone changes nothing", () => {
  const before = botSaidOf([user("hi"), bot("Hello"), user("done!")])
  expect(botSaidOf([user("hi"), bot("Hello"), user("done!"), bot("[react 👌]")])).toEqual(before)
  expect(botSaidOf([user("shipped"), bot("[react 🎉]\nCongrats")])).toEqual({ text: "Congrats", fresh: true })
  expect(botSaidOf([user("hi"), bot("[react 🦄]\nHi")])).toEqual({ text: "Hi", fresh: true })
  const checkin = [user("hi"), bot("Hello"), user(`${BOT_CHECKIN}look around`), bot("Looking."), tool]
  for (const last of ["[react 👌]", `[react 👀]\n${BOT_QUIET}`])
    expect(botSaidOf([...checkin, bot(last)])).toEqual(botSaidOf([...checkin, bot(BOT_QUIET)]))
  const lifted = { role: "assistant", blocks: [], reacts: [{ emoji: "👌" }] }
  expect(botSaidOf([user("hi"), bot("Hello"), user("done!"), lifted])).toEqual(before)
  expect(botSaidOf([...checkin, lifted])).toEqual(botSaidOf([...checkin, bot(BOT_QUIET)]))
})

const row = (id: string, kind: string, since: number, extra: Partial<TaskRow> = {}) =>
  ({
    id,
    connector: "bot",
    rowStatus: { kind, since },
    engine: { id: "claude", name: "Claude" },
    ...extra,
  }) as unknown as TaskRow
const payload = (tasks: TaskRow[]): TasksPayload => ({ tasks, attention: [], gates: [] })
const tail = (session: string, messages: TailMessage[]): Tail => ({ session, messages })

function rig(start: TaskRow[]) {
  const s = {
    rows: start,
    tabs: new Map<string, { id: string; sessionId?: string }>([["B1", { id: "tab-1", sessionId: "s1" }]]),
    reads: [] as string[],
    answers: [] as ((t: Tail | null) => void)[],
    changed: 0,
  }
  const read = withBotSaid(
    async () => payload(s.rows),
    (id, tab) => {
      s.reads.push(`${id}:${tab.id}`)
      return new Promise((resolve) => s.answers.push(resolve))
    },
    async (id) => s.tabs.get(id),
    () => s.changed++,
  )
  const said = async () => (await read()).tasks.find((r) => r.id === "B1")?.botSaid
  const answer = async (t: Tail | null) => {
    s.answers.shift()?.(t)
    await Bun.sleep(0)
  }
  return { s, read, said, answer }
}

test("one read per turn, from the chat's own engine tab, never holding up the task list", async () => {
  const { s, read, said, answer } = rig([
    row("B1", "unseen", 10),
    row("T1", "idle", 0, { connector: undefined }),
    row("R1", "idle", 0, { machine: { id: "m", label: "m" } }),
  ])
  expect(await said()).toBeUndefined()
  await read()
  await read()
  await Bun.sleep(0)
  expect(s.reads).toEqual(["B1:tab-1"])
  await answer(tail("s1", [user("hi"), bot("Hello")]))
  expect(s.changed).toBe(1)
  for (let i = 0; i < 5; i++) expect(await said()).toEqual({ text: "Hello", fresh: true })
  expect(s.reads).toHaveLength(1)
})

test("a new generation serves only its own read: same reply twice, skipped running, /clear, failed reads, engine switch, a bot that came back", async () => {
  const { s, read, said, answer } = rig([row("B1", "idle", 10)])
  await read()
  await Bun.sleep(0)
  await answer(tail("s1", [user("hi"), bot("收到")]))
  expect(await said()).toEqual({ text: "收到", fresh: true })

  s.rows = [row("B1", "running", 20)]
  await read()
  s.rows = [row("B1", "unseen", 30)]
  expect(await said()).toBeUndefined()
  await Bun.sleep(0)
  expect(s.answers).toHaveLength(1)
  const ticks = s.changed
  await answer(tail("s1", [user("hi"), bot("收到"), user("again"), bot("收到")]))
  expect(s.changed).toBe(ticks + 1)
  expect(await said()).toEqual({ text: "收到", fresh: true })

  for (const next of [row("B1", "unseen", 40), row("B1", "idle", 50)]) {
    s.rows = [next]
    expect(await said()).toBeUndefined()
    await Bun.sleep(0)
    await answer(null)
    await answer(null)
    await answer(null)
    expect(s.answers).toHaveLength(0)
    expect(await said()).toEqual({ text: "收到" })
  }

  s.tabs.set("B1", { id: "tab-1", sessionId: "s2" })
  s.rows = [row("B1", "unseen", 60)]
  await read()
  await Bun.sleep(0)
  await answer(tail("s1", [bot("from before /clear")]))
  expect(await said()).toBeUndefined()
  await answer(tail("s2", []))
  expect(await said()).toBeUndefined()

  s.rows = [row("B1", "unseen", 60, { engine: { id: "codex", name: "Codex" } })]
  s.tabs.set("B1", { id: "tab-1", sessionId: "s3" })
  await read()
  await Bun.sleep(0)
  await answer(tail("s2", [bot("a reply from the old session")]))
  expect(await said()).toBeUndefined()
  await answer(tail("s3", [bot("Codex here")]))
  expect(await said()).toEqual({ text: "Codex here", fresh: true })

  const before = s.reads.length
  s.tabs.delete("B1")
  s.rows = [row("B1", "idle", 70, { engine: { id: "codex", name: "Codex" } })]
  await read()
  await Bun.sleep(0)
  expect(await said()).toBeUndefined()
  expect(s.reads).toHaveLength(before)

  s.tabs.set("B1", { id: "tab-1" })
  s.rows = []
  await read()
  s.rows = [row("B1", "idle", 70, { engine: { id: "codex", name: "Codex" } })]
  expect(await said()).toBeUndefined()
  await Bun.sleep(0)
  expect(s.reads).toHaveLength(before + 1)
  await answer(tail("s4", [bot("Codex here")]))
  expect(await said()).toEqual({ text: "Codex here", fresh: true })
})
