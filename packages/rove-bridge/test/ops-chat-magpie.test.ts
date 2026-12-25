import { afterAll, afterEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createBot, getBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import { switchDeps } from "../src/ops/bots/bot-engine-switch.ts"
import { chatDeps, chatOps } from "../src/ops/bots/chat.ts"
import { fakeApi } from "./task-ops-harness.ts"

const { confirm } = switchDeps
switchDeps.confirm = async () => {}
afterAll(() => {
  switchDeps.confirm = confirm
})

const before = process.env.ROVE_HOME_DIR
let home = ""

afterEach(() => {
  if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = before
  rmSync(home, { recursive: true, force: true })
})

test("a bot moves to Magpie only with a model Magpie offers, keeps Claude as its harness, and leaves it for a fresh Claude conversation", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-chat-ops-"))
  process.env.ROVE_HOME_DIR = home
  const real = chatDeps.magpie
  const realClaude = chatDeps.claude
  chatDeps.claude = async () => "/usr/local/bin/claude"
  let status: Awaited<ReturnType<typeof chatDeps.magpie>> = { ready: false, reason: "off" }
  chatDeps.magpie = async () => status
  try {
    createBot({ name: "Cody", engine: "claude" })
    updateBot("cody", { taskId: "T-BOT", model: "claude-opus-5-5" })
    const { api, calls } = fakeApi({ "task.list": () => ({ tasks: [{ id: "T-BOT", vendor: "claude" }] }) })
    const op = (name: string, args: Record<string, unknown>) => chatOps[name]?.run(args, { api })
    const to = (engine: string, model?: string) =>
      op("bots.setEngine", { taskId: "T-BOT", tabId: "tab-1", engine, ...(model ? { model } : {}) })

    expect(((await op("bots.engines", {})) as { magpie: unknown }).magpie).toMatchObject({
      ready: false,
      reason: "off",
    })
    await expect(to("rove.magpie", "openai/gpt-6")).rejects.toThrow("mod is off")
    status = { ready: false, reason: "down" }
    await expect(to("rove.magpie", "openai/gpt-6")).rejects.toThrow("isn't running")
    status = { ready: true, port: 4100, models: [{ id: "openai/gpt-6", label: "GPT-6", detail: "openai/gpt-6" }] }
    await expect(to("rove.magpie", "openai/other")).rejects.toThrow("doesn't offer")
    await expect(to("rove.magpie")).rejects.toThrow()
    expect(getBot("cody")).toMatchObject({ engine: "claude", model: "claude-opus-5-5" })
    expect(calls).toEqual([])

    await to("rove.magpie", "openai/gpt-6")
    expect(getBot("cody")).toMatchObject({ engine: "rove.magpie", model: "openai/gpt-6" })
    const commands = () =>
      calls.filter(
        (c): c is { rpc: string; payload: Record<string, unknown> } => "rpc" in c && c.rpc === "task.setCommand",
      )
    expect(commands().at(-1)?.payload).toMatchObject({ vendor: "claude" })
    expect(String(commands().at(-1)?.payload.command)).toContain("_headless rove.magpie")
    const fresh = calls.filter((c) => "rpc" in c && c.rpc === "tabs.apply")
    expect(JSON.stringify(fresh.at(-1))).toContain("sessionId")

    expect(await op("bots.setModel", { taskId: "T-BOT", tabId: "tab-1", model: "openai/gpt-6" })).toEqual({
      model: "openai/gpt-6",
      live: false,
    })
    await expect(op("bots.setModel", { taskId: "T-BOT", tabId: "tab-1", model: "claude-opus-5-5" })).rejects.toThrow()
    expect(getBot("cody")?.model).toBe("openai/gpt-6")

    const before = fresh.length
    await to("claude")
    expect(getBot("cody")?.engine).toBe("claude")
    expect(getBot("cody")?.model).toBeUndefined()
    expect(String(commands().at(-1)?.payload.command)).toContain("_headless claude")
    expect(calls.filter((c) => "rpc" in c && c.rpc === "tabs.apply").length).toBe(before + 1)
  } finally {
    chatDeps.magpie = real
    chatDeps.claude = realClaude
  }
})
