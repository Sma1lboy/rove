import { afterEach, beforeEach, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { createBot, getBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import { headlessControlPath, headlessLivePath } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { sessionOps } from "../src/ops/bots/bot-session-ops.ts"
import { chatOps } from "../src/ops/bots/chat.ts"
import { fakeApi } from "./task-ops-harness.ts"

const before = process.env.ROVE_HOME_DIR
let home = ""

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-bot-effort-"))
  process.env.ROVE_HOME_DIR = home
})

afterEach(() => {
  if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = before
  rmSync(home, { recursive: true, force: true })
})

function botOn(engine: string, live?: { working: boolean }) {
  createBot({ name: "Cody", engine })
  updateBot("cody", { taskId: "T-BOT" })
  if (live) {
    const path = headlessLivePath("T-BOT", "tab-1")
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, JSON.stringify({ pid: process.pid, engine, ...live }))
  }
  const { api, calls } = fakeApi({ "task.list": () => ({ tasks: [{ id: "T-BOT", vendor: engine }] }) })
  const set = (effort: string) => sessionOps["bots.setEffort"]?.run({ taskId: "T-BOT", effort }, { api })
  const kept = () => calls.flatMap((c) => ("rpc" in c && c.rpc === "task.setVendor" ? [c.payload] : []))
  return { set, kept, calls }
}

test("a running Codex bot takes a new effort from its next turn, without a restart", async () => {
  const { set, kept, calls } = botOn("codex", { working: true })
  expect(await set("ultra")).toEqual({ effort: "ultra", applied: "now" })
  expect(getBot("cody")?.effort).toBe("ultra")
  expect(kept()).toEqual([{ taskId: "T-BOT", vendor: "codex", model: "", effort: "ultra" }])
  expect(JSON.parse(readFileSync(headlessControlPath("T-BOT", "tab-1"), "utf8"))).toEqual({
    op: "effort",
    effort: "ultra",
  })
  expect(calls.some((c) => "verb" in c && c.verb === "tab-revive")).toBe(false)
})

test("a Claude bot that is answering is not interrupted: the effort waits for its next start", async () => {
  const { set, kept, calls } = botOn("claude", { working: true })
  expect(await set("max")).toEqual({ effort: "max", applied: "next-start" })
  expect(kept()).toEqual([{ taskId: "T-BOT", vendor: "claude", model: "", effort: "max" }])
  expect(existsSync(headlessControlPath("T-BOT", "tab-1"))).toBe(false)
  expect(calls.some((c) => "verb" in c && c.verb === "tab-revive")).toBe(false)
})

test("a level the engine lacks, and any level on an engine whose bots have none, changes nothing", async () => {
  await expect(botOn("claude").set("ultra")).rejects.toThrow("low, medium, high, xhigh, max")
  updateBot("cody", { engine: "antigravity" })
  const { api } = fakeApi()
  await expect(sessionOps["bots.setEffort"]?.run({ taskId: "T-BOT", effort: "high" }, { api })).rejects.toThrow(
    "no effort setting",
  )
  expect(getBot("cody")?.effort).toBeUndefined()
})

test("bots.create starts the bot on the picked model and effort", async () => {
  const { api, calls } = fakeApi({ "task.openDir": { taskId: "T-NEW" }, "automation.list": { automations: [] } })
  await chatOps["bots.create"]?.run({ name: "Dot", engine: "codex", model: "gpt-6", effort: "low" }, { api })
  expect(getBot("dot")).toMatchObject({ engine: "codex", model: "gpt-6", effort: "low" })
  expect(calls).toContainEqual({
    rpc: "task.setVendor",
    payload: { taskId: "T-NEW", vendor: "codex", model: "gpt-6", effort: "low" },
  })
})
