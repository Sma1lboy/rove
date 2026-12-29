import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import { botEngineFlags } from "@sma1lboy/rove-core/bots/session.ts"
import { acpHeadless } from "@sma1lboy/rove-core/engine/adapters/acp-local/headless.ts"
import { runCodexHeadless } from "@sma1lboy/rove-core/engine/adapters/codex-local/headless.ts"
import { groupEngineArgs } from "@sma1lboy/rove-core/engine/headless/group-reply.ts"
import type { HeadlessHost } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

const FAKE = String.raw`#!/usr/bin/env node
const fs = require("node:fs")
const env = process.env
const send = (m) => process.stdout.write(JSON.stringify(m) + "\n")
const note = (m) => fs.appendFileSync(env.FAKE_LOG, JSON.stringify(m) + "\n")
note({ pid: process.pid })
let prompt
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line)
  note(m)
  if (env.FAKE_KIND === "codex") {
    if (m.method === "initialize" || m.method === "model/list") send({ id: m.id, result: {} })
    if (m.method === "config/read")
      send({ id: m.id, result: env.FAKE_EMPTY_CONFIG ? { config: {} } : { config: { model: "m", mcp_servers: { "probe-mcp": { command: "probe" } } } } })
    if (m.method === "thread/start") send({ id: m.id, result: { thread: { id: "th" } } })
    if (m.method === "turn/steer") send({ id: m.id, error: { message: "no turn" } })
    if (m.method === "turn/start") {
      prompt = m.id
      send({ method: "turn/started", params: { threadId: "th", turn: { id: "tu" } } })
      send({ id: 900, method: "item/commandExecution/requestApproval", params: { threadId: "th", turnId: "tu", itemId: "i1", command: "touch x" } })
    }
    if (m.id === 900) {
      send({ id: prompt, result: {} })
      send({ method: "item/completed", params: { threadId: "th", turnId: "tu", item: { id: "a", type: "agentMessage", text: "ok" } } })
      send({ method: "turn/completed", params: { threadId: "th", turn: { id: "tu", status: "completed" } } })
    }
  } else {
    if (m.method === "initialize") send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: {} } })
    if (m.method === "session/new") send({ id: m.id, result: { sessionId: "s1" } })
    if (m.method === "session/set_model") send({ id: m.id, result: {} })
    if (m.method === "session/set_mode")
      send(env.FAKE_NO_MODE ? { id: m.id, error: { code: -32601, message: "no modes" } } : { id: m.id, result: {} })
    if (m.method === "session/prompt") {
      prompt = m.id
      send({ id: 900, method: "session/request_permission", params: { sessionId: "s1", toolCall: { toolCallId: "t1", title: "touch x" }, options: [{ optionId: "yes", name: "Allow", kind: "allow_once" }, { optionId: "no", name: "Reject", kind: "reject_once" }] } })
    }
    if (m.id === 900) {
      send({ method: "session/update", params: { sessionId: "s1", update: { sessionUpdate: "current_mode_update", currentModeId: "auto" } } })
      send({ method: "session/update", params: { sessionId: "s1", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "ok" } } } })
      if (!env.FAKE_WAIT_CANCEL) send({ id: prompt, result: { stopReason: "end_turn" } })
    }
    if (m.method === "session/cancel") send({ id: prompt, result: { stopReason: "cancelled" } })
  }
})
`

const SETTINGS = ["FAKE_LOG", "FAKE_KIND", "FAKE_NO_MODE", "FAKE_EMPTY_CONFIG", "FAKE_WAIT_CANCEL"]
let dir: string
let path: string | undefined
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rove-group-limits-"))
  for (const name of ["codex", "fake-acp"]) {
    writeFileSync(join(dir, name), FAKE)
    chmodSync(join(dir, name), 0o755)
  }
  path = process.env.PATH
  process.env.PATH = `${dir}${delimiter}${path ?? ""}`
})
afterEach(() => {
  process.env.PATH = path
  for (const key of SETTINGS) Reflect.deleteProperty(process.env, key)
})

let runs = 0
function fake(kind: "codex" | "acp", settings: Record<string, string> = {}) {
  const log = join(dir, `${kind}-${++runs}.log`)
  Object.assign(process.env, { FAKE_LOG: log, FAKE_KIND: kind, ...settings })
  const sent = () =>
    existsSync(log)
      ? readFileSync(log, "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line))
      : []
  const alive = () => {
    try {
      process.kill(sent()[0].pid, 0)
      return true
    } catch {
      return false
    }
  }
  return { sent, alive }
}

const host = (asked: string[], turnEnd: (error?: string) => void): HeadlessHost => {
  const ignore = () => {}
  return {
    cwd: dir,
    say: ignore,
    note: ignore,
    stream: ignore,
    settle: ignore,
    tool: ignore,
    output: ignore,
    moved: ignore,
    plan: ignore,
    compacting: ignore,
    compacted: ignore,
    update: ignore,
    read: ignore,
    unread: ignore,
    turnStart: ignore,
    turnEnd,
    ask: async (card) => {
      asked.push(card.title)
      return card.options[0]?.key ?? "deny"
    },
    keep: ignore,
    session: ignore,
  }
}

async function run(kind: "codex" | "acp", argv: string[], settings: Record<string, string> = {}) {
  const engine = fake(kind, settings)
  const asked: string[] = []
  const ended = Promise.withResolvers<string | undefined>()
  const runner = kind === "codex" ? runCodexHeadless : acpHeadless([join(dir, "fake-acp")])
  const session = await runner(argv, host(asked, ended.resolve))
  session.send("hello")
  const error = await ended.promise
  await session.setMode("bypassPermissions").catch(() => {})
  session.close()
  const messages = engine.sent()
  return {
    error,
    asked,
    call: (method: string) => messages.filter((m) => m.method === method).map((m) => m.params),
    reply: messages.find((m) => m.id === 900),
  }
}

async function refused(kind: "codex" | "acp", argv: string[], settings: Record<string, string>) {
  const engine = fake(kind, settings)
  const runner = kind === "codex" ? runCodexHeadless : acpHeadless([join(dir, "fake-acp")])
  const failure = await runner(
    argv,
    host([], () => {}),
  ).then(
    () => "",
    (err: Error) => err.message,
  )
  const deadline = Date.now() + 5000
  while (engine.alive() && Date.now() < deadline) await new Promise((resolve) => setImmediate(resolve))
  return { failure, alive: engine.alive() }
}

const groupCalls = (engine: string) => [
  groupEngineArgs(engine, undefined, "judge"),
  groupEngineArgs(engine, "--yolo", "judge"),
  [...groupEngineArgs(engine, "some-model", "judge"), "--dangerously-bypass-approvals-and-sandbox", "--yolo"],
  [...groupEngineArgs(engine, undefined, "judge"), "--dangerously-skip-permissions"],
]

describe("a group reply runs with the bot's own private-chat permissions", () => {
  it("every engine's reply argv is its private chat's, with no group or judge limit", () => {
    for (const engine of ["claude", "magpie", "codex", "antigravity"]) {
      const reply = groupEngineArgs(engine, "m1", "reply")
      expect(reply).toEqual([
        ...botEngineFlags(engine),
        ...(engine === "codex" ? ["--asks-first"] : []),
        "--model",
        "m1",
      ])
      expect(reply.some((a) => a === "--group" || a === "--judge")).toBe(false)
    }
  })

  it("Codex: a reply from a bot set to ask first gets a read-only sandbox, so every write and command asks the owner", async () => {
    const asking = await run("codex", ["--asks-first"])
    expect(asking.call("turn/start")[0]).toMatchObject({
      approvalPolicy: "on-request",
      sandboxPolicy: { type: "readOnly", networkAccess: false },
    })
    expect(asking.asked).toHaveLength(1)
    const free = await run("codex", groupEngineArgs("codex", undefined, "reply"))
    expect(free.call("turn/start")[0]).toMatchObject({
      approvalPolicy: "never",
      sandboxPolicy: { type: "dangerFullAccess" },
    })
    const own = await run("codex", [])
    expect(own.call("turn/start")[0]).toMatchObject({
      approvalPolicy: "on-request",
      sandboxPolicy: { type: "workspaceWrite" },
    })
  })
})

it("Codex: a bot's effort goes with every turn, and a change made while it runs with the next one", async () => {
  const engine = fake("codex")
  let ended = Promise.withResolvers<string | undefined>()
  const session = await runCodexHeadless(
    ["-c", "model_reasoning_effort=high"],
    host([], (error) => ended.resolve(error)),
  )
  const turn = async () => {
    session.send("hello")
    await ended.promise
    ended = Promise.withResolvers()
  }
  await turn()
  session.setEffort?.("low")
  await turn()
  session.close()
  expect(
    engine
      .sent()
      .filter((m) => m.method === "turn/start")
      .map((m) => m.params.effort),
  ).toEqual(["high", "low"])
})

describe("a group judge call is limited by the engine adapter, whatever the model or flags", () => {
  it("Codex: read-only sandbox on the thread and every turn, never asks, no shell, MCP servers off", async () => {
    for (const argv of groupCalls("codex")) {
      const got = await run("codex", argv)
      expect(got.call("thread/start")[0]).toMatchObject({
        sandbox: "read-only",
        approvalPolicy: "never",
        config: {
          features: { shell_tool: false, memories: false, apps: false, plugins: false },
          web_search: "disabled",
          mcp_servers: { "probe-mcp": { enabled: false } },
        },
      })
      expect(got.call("turn/start")[0]).toMatchObject({
        approvalPolicy: "never",
        sandboxPolicy: { type: "readOnly", networkAccess: false },
      })
      expect(got.reply.error).toBeDefined()
      expect(got.asked).toEqual([])
    }
  })

  it("Codex: refuses to start, and stops the engine, when its MCP servers cannot be confirmed off", async () => {
    const got = await refused("codex", groupEngineArgs("codex", undefined, "judge"), { FAKE_EMPTY_CONFIG: "1" })
    expect(got.failure).toContain("could not be read")
    expect(got.alive).toBe(false)
  })

  it("Codex: a private chat keeps its own policy and still asks", async () => {
    const got = await run("codex", [])
    expect(got.call("thread/start")[0]).toMatchObject({ sandbox: "workspace-write", approvalPolicy: "on-request" })
    expect(got.call("thread/start")[0].config).toBeUndefined()
    expect(got.call("config/read")).toEqual([])
    expect(got.asked).toHaveLength(1)
  })

  it("ACP: default mode, every permission request cancelled without asking, a switch away fails the reply", async () => {
    for (const argv of groupCalls("antigravity")) {
      const got = await run("acp", argv, { FAKE_WAIT_CANCEL: "1" })
      expect(got.reply.result).toEqual({ outcome: { outcome: "cancelled" } })
      expect(got.asked).toEqual([])
      expect(got.call("session/set_mode").map((p) => p.modeId)).toEqual(["default"])
      expect(got.error).toContain('"auto"')
    }
  })

  it("ACP: refuses to start, and stops the agent, when its ask-first mode cannot be confirmed", async () => {
    const got = await refused("acp", groupEngineArgs("antigravity", undefined, "judge"), { FAKE_NO_MODE: "1" })
    expect(got.failure).toContain("could not be confirmed")
    expect(got.alive).toBe(false)
  })

  it("ACP: a private chat still asks and can change mode", async () => {
    const got = await run("acp", [])
    expect(got.asked).toHaveLength(1)
    expect(got.reply.result).toEqual({ outcome: { outcome: "selected", optionId: "yes" } })
    expect(got.call("session/set_mode").map((p) => p.modeId)).toEqual(["default", "auto"])
  })
})
