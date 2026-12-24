import { afterEach, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import { adoptLegacyConnector } from "@sma1lboy/rove-core/connectors/bot-entry.ts"
import { connectorOps } from "../src/ops/connectors.ts"
import { fakeApi } from "./task-ops-harness.ts"

const before = process.env.ROVE_HOME_DIR
let home = ""

afterEach(() => {
  restoreEnv("ROVE_HOME_DIR", before)
  rmSync(home, { recursive: true, force: true })
})

const chat = (health: unknown = {}) =>
  connectorOps["connectors.chat"]?.run({}, { api: fakeApi({ "daemon.status": { connectors: health } }).api })

test("connectors.chat says each bound chat app is set up, and whether its messages arrive", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-connectors-"))
  process.env.ROVE_HOME_DIR = home
  expect(await chat()).toEqual({
    connectors: [
      { id: "weixin", connectable: false, connected: false },
      { id: "lark", connectable: true, connected: false },
    ],
  })

  mkdirSync(join(home, ".rove", "weixin"), { recursive: true })
  writeFileSync(
    join(home, ".rove", "weixin", "account.json"),
    JSON.stringify({ accountId: "bot@im.bot", token: "t", savedAt: "2026-10-04T12:00:00.000Z" }),
  )
  mkdirSync(join(home, ".rove", "lark"), { recursive: true })
  writeFileSync(
    join(home, ".rove", "lark", "config.json"),
    JSON.stringify({ botOpenId: "ou_bot", allow: [], savedAt: "2026-11-26T12:00:00.000Z" }),
  )
  expect(await chat({ lark: { state: "down", fault: "keychain" } })).toEqual({
    connectors: [
      {
        id: "weixin",
        connectable: false,
        connected: true,
        health: { state: "starting" },
        since: "2026-10-04T12:00:00.000Z",
        bot: null,
        allow: [],
      },
      {
        id: "lark",
        connectable: true,
        connected: true,
        health: { state: "down", fault: "keychain" },
        since: "2026-11-26T12:00:00.000Z",
        bot: null,
        allow: [],
        tone: "简短直接，像同事聊天，结论先说，不客套",
      },
    ],
  })
})

test("a daemon that answers without connector health is not reported as receiving", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-connectors-"))
  process.env.ROVE_HOME_DIR = home
  mkdirSync(join(home, ".rove", "lark"), { recursive: true })
  writeFileSync(join(home, ".rove", "lark", "config.json"), JSON.stringify({ botOpenId: "ou_bot" }))
  expect(await connectorOps["connectors.chat"]?.run({}, { api: fakeApi().api })).toMatchObject({
    connectors: [{ id: "weixin" }, { id: "lark", health: { state: "down", fault: "daemon" } }],
  })
})

const run = (op: string, args: Record<string, unknown>) => connectorOps[op]?.run(args, { api: fakeApi().api })

test("Settings changes a connector's allowed senders and tone, and disconnects it", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-connectors-"))
  process.env.ROVE_HOME_DIR = home
  mkdirSync(join(home, ".rove", "lark"), { recursive: true })
  writeFileSync(join(home, ".rove", "lark", "config.json"), JSON.stringify({ botOpenId: "ou_bot", botName: "Bot" }))

  await run("connectors.chatUpdate", { id: "lark", allow: ["ou_a", " ou_a", "ou_b"], tone: "warm" })
  expect(await chat()).toMatchObject({
    connectors: [{ id: "weixin" }, { id: "lark", allow: ["ou_a", "ou_b"], tone: "warm" }],
  })

  expect(await run("connectors.chatDisconnect", { id: "lark" })).toEqual({ removed: true })
  expect(await chat()).toMatchObject({
    connectors: [{ id: "weixin" }, { id: "lark", connectable: true, connected: false }],
  })
})

test("a chat app is connected to one bot at a time, from that bot's session, and can be left with none", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-connectors-"))
  process.env.ROVE_HOME_DIR = home
  mkdirSync(join(home, ".rove", "lark"), { recursive: true })
  writeFileSync(join(home, ".rove", "lark", "config.json"), JSON.stringify({ botOpenId: "ou_bot", bot: null }))
  createBot({ name: "Scout" })
  updateBot("scout", { taskId: "T-SCOUT" })
  createBot({ name: "Alfred" })
  updateBot("alfred", { taskId: "T-ALFRED" })

  await run("connectors.chatUpdate", { id: "lark", botTaskId: "T-SCOUT" })
  await run("connectors.chatUpdate", { id: "lark", botTaskId: "T-ALFRED" })
  expect(await chat()).toMatchObject({
    connectors: [{ id: "weixin" }, { id: "lark", bot: "alfred", botTaskId: "T-ALFRED", botName: "Alfred" }],
  })
  await expect(run("connectors.chatUpdate", { id: "lark", botTaskId: "T-PLAIN" })).rejects.toThrow("not a bot")

  await run("connectors.chatUpdate", { id: "lark", botTaskId: null })
  const [, lark] = ((await chat()) as { connectors: Record<string, unknown>[] }).connectors
  expect(lark).toMatchObject({ connected: true, bot: null })
  expect(lark).not.toHaveProperty("botTaskId")
})

test("a chat app connected before bots owned it moves to the Rove bot once; its old sessions are archived, not deleted", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-connectors-"))
  process.env.ROVE_HOME_DIR = home
  const calls: [string, unknown][] = []
  const client = {
    request: async <T>(name: string, payload?: unknown) => {
      calls.push([name, payload])
      return {
        tasks: [
          { id: "T-OLD", connector: "weixin" },
          { id: "T-GONE", connector: "weixin", archived: true },
          { id: "T-SCOUT", connector: "weixin" },
          { id: "T-LARK", connector: "lark" },
        ],
      } as T
    },
  }
  expect(await adoptLegacyConnector(client, "weixin")).toBeNull()

  createBot({ name: "Rove", id: "rove" })
  createBot({ name: "Scout" })
  updateBot("scout", { taskId: "T-SCOUT" })
  calls.length = 0
  expect(await adoptLegacyConnector(client, "weixin")).toBe("rove")
  expect(calls.slice(1)).toEqual([
    ["task.archive", { taskId: "T-OLD", archived: true, force: true }],
    ["task.connector", { taskId: "T-SCOUT", connector: "bot" }],
  ])
  expect(await adoptLegacyConnector(client, "weixin", "T-SCOUT")).toBe("scout")
})

test("mcp.* bridge ops forward status, configure, token, and rotateToken to the daemon", async () => {
  const { api, calls } = fakeApi({
    "mcp.status": { enabled: false, running: false, mode: "standard" },
    "mcp.configure": { enabled: true, running: true, mode: "readonly" },
    "mcp.token": { token: "tok-1", endpointUrl: "http://127.0.0.1:7879/mcp" },
    "mcp.rotateToken": { token: "tok-2", endpointUrl: "http://127.0.0.1:7879/mcp" },
  })
  expect(await connectorOps["mcp.status"]?.run({}, { api })).toMatchObject({ enabled: false })
  expect(await connectorOps["mcp.configure"]?.run({ enabled: true, mode: "readonly" }, { api })).toMatchObject({
    enabled: true,
    mode: "readonly",
  })
  expect(await connectorOps["mcp.token"]?.run({}, { api })).toMatchObject({ token: "tok-1" })
  expect(await connectorOps["mcp.rotateToken"]?.run({}, { api })).toMatchObject({ token: "tok-2" })
  expect(calls.map((c) => ("rpc" in c ? c.rpc : c.verb))).toEqual([
    "mcp.status",
    "mcp.configure",
    "mcp.token",
    "mcp.rotateToken",
  ])
})

function restoreEnv(key: string, prev: string | undefined): void {
  if (prev === undefined) Reflect.deleteProperty(process.env, key)
  else process.env[key] = prev
}
