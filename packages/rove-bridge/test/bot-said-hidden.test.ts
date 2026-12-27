import { expect, test } from "bun:test"
import { BOT_CHECKIN, BOT_QUIET } from "@sma1lboy/rove-core/bots/store.ts"
import { type LineStore, type Tail, type TailMessage, botSaidOf, withBotSaid } from "../src/feeds/bot-lines.ts"
import type { TaskRow } from "../src/transport/protocol.ts"

const user = (text: string): TailMessage => ({ role: "user", blocks: [{ type: "text", text }] })
const bot = (text: string): TailMessage => ({ role: "assistant", blocks: [{ type: "text", text }] })
const call: TailMessage = { role: "assistant", blocks: [{ type: "tool_call" }] }
const result: TailMessage = { role: "user", blocks: [{ type: "tool_result" }] }
const MID = "Load is 43, checking who."
const talk = [user("hi"), bot("Hello")]
const peer = user("[ROVE PEER] from task T1 (skill)\n\nplease look")
const openers: [string, TailMessage[]][] = [
  ["a peer message", [peer, bot(MID)]],
  ["a routine", [user('[ROVE ROUTINE] "load" run #3 — when done, report\n\nCheck it.'), bot(MID)]],
  ["a check-in", [user(`${BOT_CHECKIN}look around`), bot(MID)]],
  ["a turn the engine started", [{ ...bot(MID), scheduled: true }]],
]

test.each(openers)("words on the way in %s that ends quiet never become the bot's line", (_, start) => {
  const ended = [...talk, ...start, call, result, bot(BOT_QUIET)]
  expect(botSaidOf(ended)).toMatchObject({ text: "Hello" })
  expect(botSaidOf(ended).fresh).toBeUndefined()
  expect(botSaidOf([...talk, ...start, call, result, bot("It was a stuck build.")])).toMatchObject({
    text: "It was a stuck build.",
    fresh: true,
  })
})

test("a turn the owner asked for keeps the words on the way, as its chat does", () => {
  expect(botSaidOf([user("why slow?"), bot(MID), call, result, bot(BOT_QUIET)])).toEqual({ text: MID, fresh: true })
})

const row = (since: number, kind: string, connector: string) =>
  ({ id: "B1", connector, rowStatus: { kind, since }, engine: { id: "codex", name: "Codex" } }) as TaskRow

function rig(saved: Record<string, unknown> = {}, connector = "bot") {
  const box = { saved, row: row(1, "idle", connector), pages: [] as Tail[], reads: 0 }
  const store: LineStore = {
    load: () => structuredClone(box.saved) as never,
    save: (lines) => {
      box.saved = structuredClone(lines)
    },
  }
  const read = withBotSaid(
    async () => ({ tasks: [box.row], attention: [], gates: [] }),
    async () => {
      box.reads++
      return box.pages.shift() ?? null
    },
    async () => ({ id: "tab-1", sessionId: "s1" }),
    () => {},
    { store, recheckMs: 60_000 },
  )
  const step = async (since: number, kind: string, ...pages: Omit<Tail, "session">[]) => {
    box.row = row(since, kind, connector)
    box.pages = pages.map((page) => ({ session: "s1", ...page }))
    await read()
    for (let i = 0; i < 40; i++) await Bun.sleep(0)
    return (await read()).tasks[0]?.botSaid?.text
  }
  return { box, step }
}

test.each(["bot", "bot-chat"])("while such a turn runs a %s keeps its line, and its end decides", async (connector) => {
  const { step } = rig({}, connector)
  expect(await step(1, "unseen", { messages: talk })).toBe("Hello")
  const mid = [...talk, peer, bot(MID), call]
  expect(await step(2, "running", { messages: mid })).toBe("Hello")
  expect(await step(3, "needs-input", { messages: mid })).toBe("Hello")
  expect(await step(4, "unseen", { messages: mid })).toBe("Hello")
  expect(await step(5, "unseen", { messages: [...mid, result, bot("A stuck build.")] })).toBe("A stuck build.")
  const again = [...mid, result, bot("A stuck build.")]
  expect(await step(6, "running", { messages: again })).toBe("A stuck build.")
  expect(await step(7, "running", { messages: [...again, peer, bot(MID), call] })).toBe("A stuck build.")
  expect(await step(8, "unseen", { messages: [...again, peer, bot(MID), call, result, bot(BOT_QUIET)] })).toBe(
    "A stuck build.",
  )
})

const deep = { messages: [bot(MID), call, result, bot(BOT_QUIET)], older: "c1" }
const page = { messages: [bot("Still checking."), call, result], older: "c2" }

test("a hidden turn longer than one page is read back to its start, and past every page the line stays", async () => {
  const found = rig()
  expect(await found.step(1, "unseen", deep, page, { messages: [...talk, peer] })).toBe("Hello")
  expect(found.box.reads).toBe(3)
  const lost = rig()
  await lost.step(1, "unseen", { messages: talk })
  expect(await lost.step(2, "unseen", deep, page, page, page)).toBe("Hello")
  expect(lost.box.reads).toBe(5)
  const owners = rig()
  expect(await owners.step(1, "unseen", deep, { messages: [user("why slow?")] })).toBe(MID)
})

test("a wrong line saved by an earlier version goes away by itself, a right one stays", async () => {
  const saved = (text: string) => ({ B1: { engine: "codex", session: "s1", said: { text }, plain: true } })
  const ended = [...talk, peer, bot(MID), call, result, bot(BOT_QUIET)]
  expect(await rig(saved(MID)).step(1, "idle", { messages: ended })).toBe("Hello")
  expect(await rig(saved(MID)).step(1, "running", { messages: ended.slice(0, -2) })).toBe("Hello")
  expect(await rig(saved(MID)).step(1, "idle", deep, page, page, page)).toBeUndefined()
  expect(await rig(saved("Hello")).step(1, "idle", deep, page, page, page)).toBe("Hello")
})
