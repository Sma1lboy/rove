import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { acpHeadless } from "@sma1lboy/rove-core/engine/adapters/acp-local/headless.ts"
import { parseAntigravityTranscript } from "@sma1lboy/rove-core/engine/adapters/antigravity-local/history.ts"
import type { HeadlessHost, HeadlessSession } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { afterEach, expect, it, vi } from "vitest"

const FAKE = String.raw`#!${process.execPath}
const fs = require("node:fs")
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n")
const update = (u) => send({ method: "session/update", params: { sessionId: "s1", update: u } })
const words = (step, text) => update({ sessionUpdate: "agent_message_chunk", messageId: "step-" + step, content: { type: "text", text } })
const tool = (status) => update({ sessionUpdate: status === "in_progress" ? "tool_call" : "tool_call_update", toolCallId: "t" + step, title: "sleep", status, ...call })
let step = 1
let call = {}
let current = null
let permission = false
let told = []
let timer = null
const end = (stopReason) => {
  send({ id: current, result: { stopReason } })
  current = null
}
const finish = () => {
  tool("completed")
  step += 2
  words(step, "heard " + told.join(","))
  told = []
  end("end_turn")
}
const work = () => {
  words(step, "Starting.")
  tool("in_progress")
  timer = setTimeout(finish, 250)
}
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line)
  if (m.id === 900 && !m.method) {
    permission = false
    return work()
  }
  if (m.method === "session/cancel") {
    clearTimeout(timer)
    tool("failed")
    step += 2
    return end("cancelled")
  }
  if (m.method === "initialize") return send({ id: m.id, result: { protocolVersion: 1, ...JSON.parse(process.env.FAKE_AGENT) } })
  if (m.method === "session/new") return send({ id: m.id, result: { sessionId: "s1" } })
  if (m.method !== "session/prompt") return send({ id: m.id, result: {} })
  const text = m.params.prompt[0].text
  fs.appendFileSync(process.env.FAKE_LOG, text + "\n")
  if (permission) return send({ id: m.id, error: { code: -32603, message: "waiting for a permission" } })
  told.push(text)
  if (current !== null) {
    end("end_turn")
    current = m.id
    return
  }
  current = m.id
  if (text === "runs") call = { name: "run_command", rawInput: { BypassSandbox: true, CommandLine: "ls -la" } }
  if (text === "asks") {
    permission = true
    return send({ id: 900, method: "session/request_permission", params: { sessionId: "s1", toolCall: { toolCallId: "p", title: "Allow?" }, options: [{ optionId: "allow", name: "Allow" }] } })
  }
  work()
})
`

const NEW = { agentInfo: { name: "Fake", version: "1.5.0" } }
const until = (check: () => void) => vi.waitFor(check, { timeout: 5000, interval: 10 })
let session: HeadlessSession | undefined

afterEach(() => {
  session?.close()
  session = undefined
  vi.unstubAllEnvs()
})

async function start(agent: object = NEW, options: Parameters<typeof acpHeadless>[1] = { steersSince: "1.5.0" }) {
  const dir = mkdtempSync(join(tmpdir(), "rove-acp-mid-turn-"))
  const bin = join(dir, "fake-acp")
  const log = join(dir, "fake.log")
  writeFileSync(bin, FAKE)
  chmodSync(bin, 0o755)
  vi.stubEnv("FAKE_LOG", log)
  vi.stubEnv("FAKE_AGENT", JSON.stringify(agent))
  const events: string[] = []
  const labels: (string | null)[] = []
  let answer = (_key: string): void => {}
  const host = {
    cwd: dir,
    note: () => {},
    stream: () => {},
    settle: (text: string) => events.push(`said ${text}`),
    tool: (label: string | null) => {
      labels.push(label)
      events.push(label ? "tool" : "tool over")
    },
    moved: () => {},
    update: () => {},
    turnStart: () => events.push("start"),
    turnEnd: (error?: string) => events.push(error ? `end: ${error}` : "end"),
    ask: () =>
      new Promise<string>((resolve) => {
        events.push("asks")
        answer = resolve
      }),
    session: () => {},
    read: (id: string) => events.push(`read ${id}`),
  } as unknown as HeadlessHost
  session = await acpHeadless([bin], options)([], host)
  const prompts = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [])
  return { session, events, labels, prompts, answer: (key: string) => answer(key) }
}

it("messages sent while a command runs join that turn, and what was written before them stays above them", async () => {
  const bot = await start()
  bot.session.send("work")
  await until(() => expect(bot.events).toContain("tool"))
  expect(await Promise.all([bot.session.steer?.("one", "a"), bot.session.steer?.("two", "b")])).toEqual([true, true])
  await until(() => expect(bot.events).toContain("end"))
  expect(bot.events).toEqual([
    "start",
    "said Starting.",
    "tool",
    "read a",
    "read b",
    "tool over",
    "said heard work,one,two",
    "end",
  ])
})

it("a message from another session joins the turn too, and a slash command waits for its end", async () => {
  const bot = await start()
  bot.session.send("work")
  await until(() => expect(bot.events).toContain("tool"))
  bot.session.send("/compact")
  bot.session.send("from a peer")
  await until(() => expect(bot.prompts()).toEqual(["work", "from a peer"]))
  await until(() => expect(bot.prompts()).toEqual(["work", "from a peer", "/compact"]))
  expect(bot.events.filter((one) => one === "start")).toHaveLength(2)
})

it("a message sent under an open permission goes in once it is answered", async () => {
  const bot = await start()
  bot.session.send("asks")
  await until(() => expect(bot.events).toContain("asks"))
  const took = bot.session.steer?.("and this", "a")
  bot.answer("allow")
  expect(await took).toBe(true)
  await until(() => expect(bot.events).toContain("said heard asks,and this"))
  expect(bot.events.filter((one) => one.startsWith("end"))).toEqual(["end"])
})

it("a message the turn was stopped on is answered next, by one hidden prompt", async () => {
  const bot = await start()
  bot.session.send("work")
  await until(() => expect(bot.events).toContain("tool"))
  await bot.session.steer?.("answer me", "a")
  await bot.session.interrupt()
  await until(() => expect(bot.events.filter((one) => one === "end")).toHaveLength(2))
  const [, , asked = ""] = bot.prompts()
  expect(bot.prompts()).toHaveLength(3)
  const line = (type: string, content: string) => JSON.stringify({ type, content, created_at: "2026-12-29T00:00:00Z" })
  const history = [
    line("USER_INPUT", "<USER_REQUEST>\nanswer me\n</USER_REQUEST>"),
    line("USER_INPUT", `<USER_REQUEST>\n${asked}\n</USER_REQUEST>`),
    line("PLANNER_RESPONSE", "Here."),
  ]
  expect(parseAntigravityTranscript(history.join("\n"), "s1").flatMap((m) => m.blocks)).toEqual([
    { type: "text", text: "answer me" },
    { type: "text", text: "Here." },
  ])
})

it("stopping with nothing unanswered starts no turn, and a new message takes the place of the hidden prompt", async () => {
  const bot = await start()
  bot.session.send("work")
  await until(() => expect(bot.events).toContain("tool"))
  await bot.session.interrupt()
  await until(() => expect(bot.events).toContain("end"))
  bot.session.send("work")
  await until(() => expect(bot.events.filter((one) => one === "tool")).toHaveLength(2))
  await bot.session.steer?.("first", "a")
  bot.session.send("/next")
  await bot.session.interrupt()
  await until(() => expect(bot.events.filter((one) => one === "end")).toHaveLength(3))
  expect(bot.prompts()).toEqual(["work", "work", "first", "/next"])
})

it.each([
  ["an older version", { agentInfo: { version: "1.4.9" } }, { steersSince: "1.5.0" }],
  ["no version", {}, { steersSince: "1.5.0" }],
  ["a version Rove can't read", { agentInfo: { version: "dev" } }, { steersSince: "1.5.0" }],
  ["an engine nobody has tested", NEW, {}],
])("%s keeps one prompt at a time", async (_name, agent, options) => {
  const bot = await start(agent, options)
  expect([bot.session.steer, bot.session.steersInto]).toEqual([undefined, undefined])
  bot.session.send("work")
  await until(() => expect(bot.events).toContain("tool"))
  bot.session.send("later")
  await until(() => expect(bot.events.filter((one) => one === "end")).toHaveLength(2))
  expect(bot.events.filter((one) => one.startsWith("said"))).toEqual([
    "said Starting.",
    "said heard work",
    "said Starting.",
    "said heard later",
  ])
})

it("a running command's line is the command, not the title agy gave it", async () => {
  const bot = await start()
  bot.session.send("runs")
  await until(() => expect(bot.labels).toContain("Bash ls -la"))
})
