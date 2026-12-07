import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { BOT_WAKE, botDeps } from "@sma1lboy/rove-api/cli/api/handlers-bots.ts"
import { ensureBotSession } from "@sma1lboy/rove-core/bots/session.ts"
import { botHome, createBot, getBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { getCustomEngineIds } from "@sma1lboy/rove-core/state/repos.ts"
import { patchStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { afterEach, beforeEach, expect, it } from "vitest"

let home: string
let before: string | undefined
const real = { ...botDeps }
let sent: [string, string][]

const client = {
  request: async (name: string) =>
    name === "task.list" ? { tasks: [] } : name === "task.openDir" ? { taskId: "T-1" } : {},
} as unknown as DaemonRpc

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-api-bot-"))
  before = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = home
  sent = []
  botDeps.claude = async () => "/bin/claude"
  botDeps.send = async (_ctx, taskId, prompt) => void sent.push([taskId, prompt])
})

afterEach(() => {
  Object.assign(botDeps, real)
  if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = before
  rmSync(home, { recursive: true, force: true })
})

it("bot-create makes the bot, opens its session and sends the first message", async () => {
  const made = await invokeVerb("bot-create", ["--name", "Butler"], { client })
  expect(made).toMatchObject({
    bot: { id: "butler" },
    home: botHome("butler"),
    taskId: "T-1",
    created: true,
    greeted: true,
  })
  expect(sent).toHaveLength(1)
  expect(sent[0]?.[0]).toBe("T-1")
  expect(sent[0]?.[1].startsWith(BOT_WAKE)).toBe(true)
  expect(await invokeVerb("bots", [], { client })).toMatchObject({ bots: [{ id: "butler", taskId: "T-1" }] })
})

it("--no-hello sends nothing, and a taken id is refused", async () => {
  expect(await invokeVerb("bot-create", ["--name", "Butler", "--no-hello"], { client })).toMatchObject({
    greeted: false,
  })
  expect(sent).toEqual([])
  await expect(invokeVerb("bot-create", ["--name", "Butler"], { client })).rejects.toMatchObject({ code: "BAD_BOT" })
})

it("a bot from the old claude-sdk engines keeps its session and moves to headless Claude", async () => {
  patchStateFile({ customEngineIds: ["claude-sdk", "claude-sdk-claudecpa", "mine"] })
  createBot({ name: "Old", engine: "claude-sdk-claudecpa", cli: "rove" })
  updateBot("old", { taskId: "T-OLD" })
  const asked: [string, Record<string, unknown>][] = []
  const old = {
    request: async (name: string, payload: Record<string, unknown>) => {
      asked.push([name, payload])
      return name === "task.list" ? { tasks: [{ id: "T-OLD", vendor: "claude-sdk-claudecpa" }] } : {}
    },
  } as unknown as DaemonRpc
  expect(await ensureBotSession(old, getBot("old") ?? never())).toBe("T-OLD")
  const [, set] = asked.find(([name]) => name === "task.setCommand") ?? never()
  expect(set).toMatchObject({ taskId: "T-OLD", vendor: "claude" })
  expect(String(set.command)).toMatch(/ _headless claude --dangerously-skip-permissions$/)
  expect(asked.map(([name]) => name)).not.toContain("task.openDir")
  expect(getBot("old")?.engine).toBe("claude")
  expect(getCustomEngineIds()).toEqual(["mine"])
})

function never(): never {
  throw new Error("missing")
}

it("--from installs a bot package, and a package of the wrong shape is refused", async () => {
  botDeps.read = async (src) =>
    src.endsWith("ok.json") ? JSON.stringify({ name: "Scout", id: "scout", prompt: "Watch my pull requests." }) : "[1]"
  expect(await invokeVerb("bot-create", ["--from", "https://example.test/ok.json"], { client })).toMatchObject({
    bot: { id: "scout", name: "Scout" },
    greeted: true,
  })
  expect(readFileSync(join(botHome("scout"), "SOUL.md"), "utf8")).toContain("Watch my pull requests.")
  await expect(invokeVerb("bot-create", ["--from", "https://example.test/bad.json"], { client })).rejects.toMatchObject(
    {
      code: "BAD_BOT_PACKAGE",
    },
  )
  Object.assign(botDeps, { read: real.read })
  await expect(invokeVerb("bot-create", ["--from", "http://example.test/x.json"], { client })).rejects.toMatchObject({
    code: "BAD_BOT_PACKAGE",
  })
})
