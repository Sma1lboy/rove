import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { BOT_WAKE, botDeps } from "@sma1lboy/rove-api/cli/api/handlers-bots.ts"
import { botHome } from "@sma1lboy/rove-core/bots/store.ts"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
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
