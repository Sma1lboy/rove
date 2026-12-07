import { afterEach, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createBot, getBot, readBotFile, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import { chatDeps, chatOps } from "../src/ops/chat.ts"
import { fakeApi } from "./task-ops-harness.ts"

const before = process.env.ROVE_HOME_DIR
let home = ""

afterEach(() => {
  if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = before
  rmSync(home, { recursive: true, force: true })
})

const run = (op: string, args: Record<string, unknown>) => chatOps[op]?.run(args, { api: fakeApi().api })

test("a bot's soul and memory are read and saved through its session, and no other file or task is", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-chat-ops-"))
  process.env.ROVE_HOME_DIR = home
  createBot({ name: "Alfred" })
  updateBot("alfred", { taskId: "T-BOT" })

  const read = (await run("bots.files", { taskId: "T-BOT" })) as { files: Record<string, string> }
  expect(Object.keys(read.files)).toEqual(["SOUL.md", "MEMORY.md"])
  expect(read.files["SOUL.md"]).toContain("I am Alfred")

  await run("bots.fileSave", { taskId: "T-BOT", file: "MEMORY.md", text: "- reads the brief on Lark\n" })
  await run("bots.fileSave", { taskId: "T-BOT", file: "SOUL.md", text: "" })
  expect(await run("bots.files", { taskId: "T-BOT" })).toEqual({
    files: { "SOUL.md": "", "MEMORY.md": "- reads the brief on Lark\n" },
  })

  await expect(run("bots.fileSave", { taskId: "T-BOT", file: "AGENTS.md", text: "x" })).rejects.toThrow("file must be")
  await expect(run("bots.files", { taskId: "T-OTHER" })).rejects.toThrow("not a bot's session")
})

test("bots.create makes a bot from a name and a purpose, opens its session and greets it once", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-chat-ops-"))
  process.env.ROVE_HOME_DIR = home
  const found = chatDeps.claude
  const { api, calls } = fakeApi({
    "task.openDir": { taskId: "T-NEW" },
    "task.list": () => ({ tasks: [{ id: "T-NEW" }] }),
  })
  const create = (args: Record<string, unknown>) => chatOps["bots.create"]?.run(args, { api })
  try {
    chatDeps.claude = async () => {
      throw new Error("not found")
    }
    await expect(create({ name: "Scout" })).rejects.toThrow("Claude Code is not installed")
    expect(getBot("scout")).toBeNull()

    chatDeps.claude = async () => "/bin/claude"
    expect(await create({ name: "Scout", prompt: "Watch my pull requests.", hello: "hi" })).toEqual({ taskId: "T-NEW" })
    expect(readBotFile("scout", "SOUL.md")).toContain("## What I am for\n\nWatch my pull requests.")
    expect(getBot("scout")).toMatchObject({ engine: "claude-sdk", taskId: "T-NEW" })

    expect(await create({ template: "rove", hello: "hi" })).toEqual({ taskId: "T-NEW" })
    expect(readBotFile("rove", "SOUL.md")).toContain("rove api list")
    await create({ template: "rove", hello: "hi" })
    expect(calls.filter((c) => "verb" in c && c.verb === "send")).toHaveLength(2)
    await expect(create({ name: "Scout" })).rejects.toThrow("already exists")
  } finally {
    chatDeps.claude = found
  }
})

test("commands.list reads the task's directory for the engine named", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-chat-ops-"))
  mkdirSync(join(home, "work", ".claude", "commands"), { recursive: true })
  writeFileSync(join(home, "work", ".claude", "commands", "ship.md"), "---\ndescription: Ship it\n---\n")
  const api = fakeApi().api
  const listed = (await chatOps["commands.list"]?.run(
    { taskId: "T-1", protocol: "claude" },
    { api: { ...api, verb: async () => ({ task: { worktreePath: join(home, "work") } }) } as typeof api },
  )) as { commands: { name: string; source: string; description?: string }[] }
  expect(listed.commands).toContainEqual({ name: "ship", source: "project", description: "Ship it" })
  expect(listed.commands[0]).toEqual({ name: "clear", source: "builtin" })
  expect(await run("commands.list", { taskId: "T-1", protocol: "codex" })).toEqual({ commands: [] })
})
