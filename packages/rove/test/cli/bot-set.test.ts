import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { createBot, getBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import { headlessControlPath, headlessLivePath } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const rpc = vi.hoisted(() => ({ calls: [] as [string, unknown][] }))

vi.mock("@sma1lboy/rove-core/client/daemon-session.ts", async (original) => ({
  ...(await original<typeof import("@sma1lboy/rove-core/client/daemon-session.ts")>()),
  openDaemonSession: async () => ({
    client: {
      request: async (name: string, payload?: unknown) => {
        rpc.calls.push([name, payload])
        if (name === "task.list") return { tasks: [{ id: "T-BOT", title: "Cody", vendor: "claude", model: "" }] }
        if (name === "automation.create") return { automation: { id: "A1" } }
        return {}
      },
    },
    close() {},
  }),
}))

import { runBotSubcommand } from "../../src/cli/commands/bot-cmd.ts"

let home: string
let before: string | undefined
let out: string[]

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-bot-set-"))
  before = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = home
  rpc.calls = []
  out = []
  vi.spyOn(console, "log").mockImplementation((line: string) => void out.push(line))
  createBot({ name: "Cody", engine: "claude" })
  updateBot("cody", { taskId: "T-BOT" })
})

afterEach(() => {
  vi.restoreAllMocks()
  if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = before
  rmSync(home, { recursive: true, force: true })
})

test("bot set --model keeps the model for the bot's next launches when its conversation is not running", async () => {
  await runBotSubcommand(["set", "cody", "--model", "claude-sonnet-5-5", "--json"])
  expect(getBot("cody")?.model).toBe("claude-sonnet-5-5")
  expect(rpc.calls).toContainEqual([
    "task.setVendor",
    { taskId: "T-BOT", vendor: "claude", model: "claude-sonnet-5-5" },
  ])
  expect(JSON.parse(out.at(-1) ?? "")).toMatchObject({
    taskId: "T-BOT",
    live: false,
    bot: { model: "claude-sonnet-5-5" },
  })
})

test("bot set --model switches a running conversation at once", async () => {
  const live = headlessLivePath("T-BOT", "tab-1")
  mkdirSync(dirname(live), { recursive: true })
  writeFileSync(live, JSON.stringify({ pid: process.pid, engine: "claude", working: false }))
  await runBotSubcommand(["set", "cody", "--model", "claude-opus-5-5"])
  const control = readFileSync(headlessControlPath("T-BOT", "tab-1"), "utf8").trim()
  expect(JSON.parse(control)).toEqual({ op: "model", model: "claude-opus-5-5" })
  expect(out.at(-1)).toContain("switched now")
})

test("bot set --effort keeps the level for the bot's next launches", async () => {
  await runBotSubcommand(["set", "cody", "--effort", "high"])
  expect(getBot("cody")?.effort).toBe("high")
  expect(rpc.calls).toContainEqual(["task.setVendor", { taskId: "T-BOT", vendor: "claude", model: "", effort: "high" }])
})

test("bot set without --model changes nothing and says what it needs", async () => {
  const exit = vi.spyOn(process, "exit").mockImplementation(((code: number) => {
    throw new Error(`exit ${code}`)
  }) as never)
  const err = vi.spyOn(process.stderr, "write").mockImplementation(() => true)
  await expect(runBotSubcommand(["set", "cody"])).rejects.toThrow("exit 2")
  expect(exit).toHaveBeenCalledWith(2)
  expect(String(err.mock.calls[0]?.[0])).toContain("set needs --model MODEL")
  expect(getBot("cody")?.model).toBeUndefined()
  expect(rpc.calls).toEqual([])
})
