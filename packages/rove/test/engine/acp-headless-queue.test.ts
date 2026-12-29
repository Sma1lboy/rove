import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { acpHeadless } from "@sma1lboy/rove-core/engine/adapters/acp-local/headless.ts"
import type { HeadlessAsk, HeadlessHost } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { expect, it } from "vitest"

const FAKE = String.raw`#!${process.execPath}
const fs = require("node:fs")
const send = (m) => process.stdout.write(JSON.stringify(m) + "\n")
const log = (m) => fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify(m) + "\n")
const mode = process.env.FAKE_MODE
let inflight = 0
let answerPermission = null
let answerCancel = null
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line)
  if (m.id === 900 && !m.method) {
    log({ kind: "permission", outcome: m.result?.outcome ?? null })
    answerPermission?.(m)
    return
  }
  if (m.method === "session/cancel") {
    answerCancel?.()
    return
  }
  if (m.method === "initialize") return send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: {} } })
  if (m.method === "session/new") return send({ id: m.id, result: { sessionId: "s1" } })
  if (m.method === "session/set_mode" || m.method === "session/set_model") return send({ id: m.id, result: {} })
  if (m.method !== "session/prompt") return send({ id: m.id, result: {} })
  const text = m.params.prompt[0].text
  inflight++
  log({ kind: "prompt", text, inflight })
  if (mode === "permission" && text === "first") {
    send({ id: 900, method: "session/request_permission", params: { sessionId: "s1", toolCall: { toolCallId: "p1", title: "Allow?" }, options: [{ optionId: "allow", name: "Allow" }, { optionId: "deny", name: "Deny" }] } })
    answerPermission = () => {
      inflight--
      send({ id: m.id, result: { stopReason: "end_turn" } })
    }
    return
  }
  if (mode === "ask" && text === "first") {
    send({ method: "session/update", params: { sessionId: "s1", update: { sessionUpdate: "tool_call", toolCallId: "q1", name: "ask_question", rawInput: { questions: [{ question: "Pick one", options: [{ label: "Red" }, { label: "Blue" }] }] } } } })
    inflight--
    send({ id: m.id, result: { stopReason: "end_turn" } })
    return
  }
  if (mode === "cancel" && text === "first") {
    answerCancel = () => {
      inflight--
      send({ id: m.id, result: { stopReason: "cancelled" } })
    }
    return
  }
  setTimeout(() => {
    inflight--
    send({ method: "session/update", params: { sessionId: "s1", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "ok " + text } } } })
    send({ id: m.id, result: { stopReason: "end_turn" } })
  }, 80)
})
`

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
async function waitFor(fn: () => boolean, ms = 5000) {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    if (fn()) return
    await sleep(20)
  }
  throw new Error("timed out")
}

async function setup(mode: string) {
  const dir = mkdtempSync(join(tmpdir(), "rove-acp-queue-"))
  const bin = join(dir, "fake-acp")
  const logPath = join(dir, "fake.log")
  writeFileSync(bin, FAKE)
  chmodSync(bin, 0o755)
  process.env.FAKE_LOG = logPath
  process.env.FAKE_MODE = mode
  const asked: HeadlessAsk[] = []
  const events: string[] = []
  const answers: ((key: string) => void)[] = []
  const host: HeadlessHost = {
    cwd: dir,
    say: () => {},
    note: () => {},
    stream: () => {},
    settle: () => {},
    tool: () => {},
    output: () => {},
    moved: () => {},
    plan: () => {},
    compacting: () => {},
    compacted: () => {},
    update: () => {},
    turnStart: () => events.push("start"),
    turnEnd: (error) => events.push(error ? `end:${error}` : "end"),
    ask: (card) => {
      asked.push(card)
      return new Promise<string>((resolve) => answers.push(resolve))
    },
    keep: () => {},
    session: () => {},
    read: () => {},
    unread: () => {},
  }
  const session = await acpHeadless([bin])([], host)
  const log = () =>
    existsSync(logPath)
      ? readFileSync(logPath, "utf8")
          .trim()
          .split("\n")
          .filter(Boolean)
          .map((line) => JSON.parse(line) as { kind: string; text?: string; inflight?: number })
      : []
  const prompts = () => log().filter((m) => m.kind === "prompt")
  return {
    session,
    asked,
    events,
    prompts,
    log,
    answer: (key: string) => answers.shift()?.(key),
    close: () => session.close(),
  }
}

it("sends ACP prompts one at a time and keeps queued messages in order", async () => {
  const rig = await setup("serial")
  try {
    rig.session.send("first")
    rig.session.send("second")
    rig.session.send("third")
    await waitFor(() => rig.prompts().length === 3 && rig.events.filter((e) => e === "end").length === 3)
    const prompts = rig.prompts()
    expect(prompts.map((p) => p.text)).toEqual(["first", "second", "third"])
    expect(prompts.map((p) => p.inflight)).toEqual([1, 1, 1])
  } finally {
    rig.close()
  }
})

it("queues a busy message until an open permission card is answered", async () => {
  const rig = await setup("permission")
  try {
    rig.session.send("first")
    await waitFor(() => rig.asked.length === 1)
    rig.session.send("second")
    await sleep(150)
    expect(rig.prompts().map((p) => p.text)).toEqual(["first"])
    rig.answer("allow")
    await waitFor(() => rig.prompts().length === 2 && rig.events.filter((e) => e === "end").length === 2)
    expect(rig.prompts().map((p) => p.text)).toEqual(["first", "second"])
    expect(rig.prompts().map((p) => p.inflight)).toEqual([1, 1])
  } finally {
    rig.close()
  }
})

it("stops only the active prompt and still runs the queued message", async () => {
  const rig = await setup("cancel")
  try {
    rig.session.send("first")
    await waitFor(() => rig.prompts().length === 1)
    rig.session.send("second")
    await sleep(120)
    expect(rig.prompts().map((p) => p.text)).toEqual(["first"])
    await rig.session.interrupt()
    await waitFor(() => rig.prompts().length === 2 && rig.events.filter((e) => e === "end").length === 2)
    expect(rig.prompts().map((p) => p.text)).toEqual(["first", "second"])
    expect(rig.prompts().map((p) => p.inflight)).toEqual([1, 1])
  } finally {
    rig.close()
  }
})

it("queues a busy message while an ask card is open and answers with the chosen label first", async () => {
  const rig = await setup("ask")
  try {
    rig.session.send("first")
    await waitFor(() => rig.asked.length === 1)
    rig.session.send("second")
    await sleep(150)
    expect(rig.prompts().map((p) => p.text)).toEqual(["first"])
    rig.answer("0")
    await waitFor(() => rig.prompts().length === 3 && rig.events.filter((e) => e === "end").length === 2)
    expect(rig.prompts().map((p) => p.text)).toEqual(["first", "Red", "second"])
    expect(rig.prompts().map((p) => p.inflight)).toEqual([1, 1, 1])
  } finally {
    rig.close()
  }
})
