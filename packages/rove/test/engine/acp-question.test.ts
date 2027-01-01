import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { acpHeadless } from "@sma1lboy/rove-core/engine/adapters/acp-local/headless.ts"
import {
  type HostTurnState,
  createHeadlessHostBridge,
  createHostIO,
  createLiveState,
} from "@sma1lboy/rove-core/engine/headless/host-runtime.ts"
import {
  ASK_DEFERRED,
  ASK_DISMISSED,
  ASK_IN_WORDS,
  type HeadlessSession,
} from "@sma1lboy/rove-core/engine/headless/live.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const FAKE = String.raw`#!${process.execPath}
const fs = require("node:fs")
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n")
const update = (u) => send({ method: "session/update", params: { sessionId: "s1", update: u } })
const text = (text, messageId) => update({ sessionUpdate: "agent_message_chunk", messageId, content: { type: "text", text } })
const TEA = { question: "Tea?", options: ["(Recommended) Green", "Black"] }
const MILK = { question: "Milk?", options: ["Yes", "No"] }
let asked = null
const tool = (sessionUpdate, status) => update({ sessionUpdate, toolCallId: "q1", name: "ask_question", status, rawInput: { questions: asked } })
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line)
  if (m.method === "initialize") return send({ id: m.id, result: { protocolVersion: 1, agentInfo: { version: "1.6.7" } } })
  if (m.method === "session/new") return send({ id: m.id, result: { sessionId: "s1" } })
  if (m.method !== "session/prompt") return m.id === undefined ? undefined : send({ id: m.id, result: {} })
  const said = m.params.prompt[0].text
  fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify(said) + "\n")
  if (asked) {
    tool("tool_call_update", "completed")
    asked = null
    text("Thanks.", "step-3")
  } else if (said.startsWith("ask")) {
    asked = said === "ask two" ? [TEA, MILK] : [TEA]
    text("Before I go on:", "step-1")
    tool("tool_call", "in_progress")
    tool("tool_call_update", "pending")
    text("\nTea?\n- [1] (Recommended) Green\n- [2] Black\n")
  } else text("Plain.", "step-5")
  send({ id: m.id, result: { stopReason: "end_turn" } })
})
`

const until = (check: () => void) => vi.waitFor(check, { timeout: 5000, interval: 10 })
let session: HeadlessSession | undefined

beforeEach(() => void vi.spyOn(process.stdout, "write").mockImplementation(() => true))
afterEach(() => {
  session?.close()
  session = undefined
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

async function start(opening: string) {
  const dir = mkdtempSync(join(tmpdir(), "rove-acp-question-"))
  const log = join(dir, "fake.log")
  writeFileSync(join(dir, "fake-acp"), FAKE)
  chmodSync(join(dir, "fake-acp"), 0o755)
  vi.stubEnv("FAKE_LOG", log)
  const live = createLiveState("antigravity", [], null)
  const kept: string[] = []
  const written: string[] = []
  const turn = { sessionId: "", stops: 0, answer: null, accept: () => {} } as unknown as HostTurnState
  const bridge = createHeadlessHostBridge({
    engine: "antigravity",
    cwd: dir,
    io: createHostIO("agy"),
    live: {
      ...live,
      set: (patch) => {
        if (patch.text) written.push(patch.text)
        live.set(patch)
      },
    },
    reporter: {
      report: async () => {},
      raiseGate: async (gate: { question: string }) => kept.push(gate.question) > 0,
      ownerWatching: () => false,
    } as never,
    turn,
    report: () => {},
  })
  const mine = await acpHeadless([join(dir, "fake-acp")], { steersSince: "1.5.0" })([], bridge.host)
  session = mine
  turn.submit = (text) => {
    bridge.turnStart()
    mine.send(text)
  }
  turn.interrupt = () => {
    while (live.get().ask && turn.answer) turn.answer("deny")
    void mine.interrupt()
  }
  bridge.reply(opening)
  await until(() => expect(live.get().ask?.title).toBe("Tea?"))
  const heard = () =>
    (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []).slice(1).map((line) => JSON.parse(line))
  const rested = () =>
    until(() => expect([live.get().ask, live.get().working, live.get().settled]).toEqual([null, false, "Thanks."]))
  return { live: live.get, kept, written, heard, rested, reply: bridge.reply, turn }
}

it("a question is one card: its words are not also written as a reply", async () => {
  const bot = await start("ask")
  expect(bot.live().ask).toMatchObject({
    question: true,
    options: [{ label: "(Recommended) Green" }, { label: "Black" }],
  })
  expect(bot.live().settled).toBe("Before I go on:")
  expect(bot.written.join("")).not.toContain("[1]")
  bot.turn.answer?.("1")
  await bot.rested()
  expect(bot.heard()).toEqual(["Black"])
})

it("typed words answer the open question once, and no second card is kept", async () => {
  const bot = await start("ask")
  bot.reply("no idea, you decide", true)
  await bot.rested()
  expect(bot.heard()).toEqual([`${ASK_IN_WORDS}\n\nno idea, you decide`])
  expect(bot.kept).toEqual([])
})

it("a message from another session does not answer the question, which is kept", async () => {
  const bot = await start("ask")
  bot.reply("[ROVE PEER] from task x\nbuild is green")
  await bot.rested()
  expect(bot.heard()).toEqual([`${ASK_DEFERRED}\n\n[ROVE PEER] from task x\nbuild is green`])
  expect(bot.kept).toEqual(["Tea?"])
})

it("every question of a call is asked, and each keeps its own answer", async () => {
  const bot = await start("ask two")
  bot.turn.answer?.("0")
  await until(() => expect(bot.live().ask?.title).toBe("Milk?"))
  bot.turn.answer?.("1")
  await bot.rested()
  expect(bot.heard()).toEqual(['"Tea?"="(Recommended) Green"\n"Milk?"="No"'])
})

it("skipping tells the agent so; Stop says nothing and leaves it stopped", async () => {
  const skipped = await start("ask")
  skipped.turn.answer?.("deny")
  await skipped.rested()
  expect(skipped.heard()).toEqual([ASK_DISMISSED])
  session?.close()
  const stopped = await start("ask two")
  stopped.turn.interrupt(false)
  await until(() => expect([stopped.live().ask, stopped.live().working]).toEqual([null, false]))
  expect(stopped.heard()).toEqual([])
})
