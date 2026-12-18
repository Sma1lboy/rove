import { afterEach, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { readBotFile, writeBotFile } from "@sma1lboy/rove-core/bots/bot-files.ts"
import { createBot, getBot, listBots, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import { roleOps } from "../src/ops/bots/bot-roles.ts"
import { chatDeps, chatOps } from "../src/ops/bots/chat.ts"
import { fakeApi } from "./task-ops-harness.ts"

const before = process.env.ROVE_HOME_DIR
let home = ""

afterEach(() => {
  if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = before
  rmSync(home, { recursive: true, force: true })
})

type Role = { id: string; name: string; purpose: string }
type Roles = { roles: Role[]; role?: Role }

test("a personal role keeps only a name and a purpose, runs nothing, and changing or removing it leaves bots as they are", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-roles-"))
  process.env.ROVE_HOME_DIR = home
  const { api, calls } = fakeApi({ "task.openDir": { taskId: "T-2" }, "task.list": () => ({ tasks: [{ id: "T-2" }] }) })
  const run = (op: string, args: Record<string, unknown> = {}) => roleOps[op]?.run(args, { api }) as Promise<Roles>

  createBot({ name: "Scout", prompt: "Write release notes from merged pull requests." })
  updateBot("scout", { taskId: "T-1", wake: "A-1", off: ["github"] })
  const scout = JSON.stringify(getBot("scout"))
  const soul = readBotFile("scout", "SOUL.md")

  expect(await run("bots.roles")).toEqual({ roles: [] })
  const saved = await run("bots.roleSave", { name: " Release notes ", purpose: " Write release notes. " })
  expect(saved.role).toMatchObject({ name: "Release notes", purpose: "Write release notes." })
  expect(Object.keys(saved.role ?? {}).sort()).toEqual(["id", "name", "purpose", "updatedAt"])
  const id = saved.role?.id as string
  expect(readFileSync(join(home, ".rove", "bots", ".roles.json"), "utf8")).not.toContain("scout")
  expect(listBots().map((bot) => bot.id)).toEqual(["scout"])

  await expect(run("bots.roleSave", { name: "release NOTES", purpose: "x" })).rejects.toThrow("already have a role")
  await expect(run("bots.roleSave", { name: "Empty", purpose: "  " })).rejects.toThrow()
  await expect(run("bots.roleSave", { id: "gone", name: "Ghost", purpose: "x" })).rejects.toThrow("removed")
  expect(calls).toEqual([])

  const found = chatDeps.claude
  chatDeps.claude = async () => "/bin/claude"
  try {
    await chatOps["bots.create"]?.run({ name: "Release notes", prompt: saved.role?.purpose }, { api })
  } finally {
    chatDeps.claude = found
  }
  const made = getBot("release-notes")
  expect(made).not.toHaveProperty("off")
  expect(readBotFile("release-notes", "SOUL.md")).toContain("## What I am for\n\nWrite release notes.")
  expect(readBotFile("release-notes", "MEMORY.md")).toBe("")
  const madeSoul = readBotFile("release-notes", "SOUL.md")

  const edited = await run("bots.roleSave", { id, name: "Changelog", purpose: "Write the changelog." })
  expect(edited.roles).toHaveLength(1)
  expect(edited.roles[0]).toMatchObject({ id, name: "Changelog", purpose: "Write the changelog." })
  expect(await run("bots.roleDelete", { id })).toEqual({ roles: [] })
  expect(await run("bots.roleDelete", { id })).toEqual({ roles: [] })

  expect(JSON.stringify(getBot("scout"))).toBe(scout)
  expect(readBotFile("scout", "SOUL.md")).toBe(soul)
  expect(readBotFile("release-notes", "SOUL.md")).toBe(madeSoul)
  expect(existsSync(join(home, ".rove", "bots", "scout", "bot.json"))).toBe(true)
  expect(
    calls.every(
      (c) =>
        "rpc" in c &&
        [
          "task.list",
          "task.openDir",
          "task.setCommand",
          "task.pin",
          "task.connector",
          "automation.create",
          "automation.list",
        ].includes(c.rpc),
    ),
  ).toBe(true)

  for (let n = 0; n < 12; n++) await run("bots.roleSave", { name: `Role ${n}`, purpose: "x" })
  await expect(run("bots.roleSave", { name: "One more", purpose: "x" })).rejects.toThrow("remove one")
})

test("offering a bot's purpose as a role reads only its purpose part, in English or Chinese, and never its memory", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-roles-"))
  process.env.ROVE_HOME_DIR = home
  const { api } = fakeApi()
  const ask = (id: string) => roleOps["bots.rolePurpose"]?.run({ taskId: id }, { api })
  createBot({ name: "Scout", prompt: "Write release notes.\nKeep them short." })
  updateBot("scout", { taskId: "T-1" })
  writeBotFile("scout", "MEMORY.md", "- Project Alpha ships Friday\n")
  const en = await ask("T-1")
  expect(en).toEqual({ name: "Scout", purpose: "Write release notes.\nKeep them short.", heading: "What I am for" })
  expect(JSON.stringify(en)).not.toContain("Alpha")

  writeBotFile(
    "scout",
    "SOUL.md",
    "# 我是谁\n\n我是 Scout。\n\n## 我是做什么的\n\n把合并的 PR 写成发布说明。\n\n## 我怎么说话\n\n- 简短。\n",
  )
  expect(await ask("T-1")).toEqual({ name: "Scout", purpose: "把合并的 PR 写成发布说明。", heading: "我是做什么的" })

  writeBotFile("scout", "SOUL.md", "# Notes\n\n## Clients\n\nAlpha pays late.\n")
  expect(await ask("T-1")).toEqual({ name: "Scout", purpose: "", heading: null })
  await expect(ask("T-OTHER")).rejects.toThrow("not a bot's session")
})

test("roles that cannot be read are never treated as none and saved over", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-roles-"))
  process.env.ROVE_HOME_DIR = home
  const { api } = fakeApi()
  const run = (op: string, args: Record<string, unknown> = {}) => roleOps[op]?.run(args, { api })
  const file = join(home, ".rove", "bots", ".roles.json")
  mkdirSync(join(home, ".rove", "bots"), { recursive: true })
  for (const damaged of [
    '[{"id":"a1","name":"Release notes","purpose":"Write',
    "{}",
    '[{"id":"a1","name":"Kept"},{"id":"b2"}]',
  ]) {
    writeFileSync(file, damaged)
    await expect(run("bots.roles")).rejects.toThrow("nothing was changed")
    await expect(run("bots.roleSave", { name: "New", purpose: "x" })).rejects.toThrow("nothing was changed")
    await expect(run("bots.roleDelete", { id: "a1" })).rejects.toThrow("nothing was changed")
    expect(readFileSync(file, "utf8")).toBe(damaged)
  }
})
