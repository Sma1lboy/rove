import { spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { selfDeps } from "@sma1lboy/rove-api/cli/api/bot-group/group-self.ts"
import { callDeps } from "@sma1lboy/rove-api/cli/api/bot-group/verbs-group.ts"
import { readBotFile, writeBotFile } from "@sma1lboy/rove-core/bots/bot-files.ts"
import { shareFiles } from "@sma1lboy/rove-core/bots/group-files.ts"
import { takeWakes } from "@sma1lboy/rove-core/bots/group-session.ts"
import { dissolveGroup, postBotMessage, saveGroup } from "@sma1lboy/rove-core/bots/group-store.ts"
import { type BotGroup, groupMembers } from "@sma1lboy/rove-core/bots/group.ts"
import { botHome, createBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { afterEach, beforeEach, expect, it } from "vitest"
import { expectApiError } from "./api-handler-fixtures.ts"

let home: string
let before: string | undefined
const real = { ...selfDeps }
const realCall = { ...callDeps }
let me: { taskId: string; tabId: string; group?: { id: string; seq: number; botId: string } } | null
let tasks: unknown[] = []

const client = {
  request: async (name: string, payload: { taskId?: string }) =>
    name === "task.list"
      ? { tasks }
      : name === "delivery.list"
        ? { deliveries: payload.taskId === "T-job" ? [{ status: "reported", report: { outcome: "done" } }] : [] }
        : {},
} as unknown as DaemonRpc
const api = (verb: string, args: string[] = []) => invokeVerb(verb, args, { client })

function makeGroup(name = "Launch"): BotGroup {
  return saveGroup(
    name,
    groupMembers([
      { id: "scout", taskId: "T-scout", name: "Scout" },
      { id: "writer", taskId: "T-writer", name: "Writer" },
    ]),
  )
}
const inGroup = (group: BotGroup, taskId = "T-scout", botId = "scout") => {
  me = { taskId, tabId: `grp-${group.id}`, group: { id: group.id, seq: 1, botId } }
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-api-group-"))
  before = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = home
  for (const [id, name] of [
    ["scout", "Scout"],
    ["writer", "Writer"],
  ] as const) {
    createBot({ id, name, soul: `I am ${name}.` })
    updateBot(id, { taskId: `T-${id}` })
  }
  me = null
  tasks = []
  selfDeps.self = async () => me
})

afterEach(() => {
  Object.assign(selfDeps, real)
  Object.assign(callDeps, realCall)
  if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = before
  rmSync(home, { recursive: true, force: true })
})

it("group tools answer only a session Rove placed in that group, and stop once it was left or dissolved", async () => {
  const group = makeGroup()
  await expectApiError(() => api("group-info"), "NOT_IN_GROUP")
  me = { taskId: "T-scout", tabId: "tab-1" }
  await expectApiError(() => api("group-info"), "NOT_IN_GROUP")
  inGroup(group)
  expect(await api("group-info")).toMatchObject({
    group: { name: "Launch" },
    you: { name: "Scout" },
    members: [{ name: "Scout", you: true }, { name: "Writer" }],
  })
  saveGroup("Launch", [group.members[1] as BotGroup["members"][number]], { id: group.id, updated: group.updated })
  await expectApiError(() => api("group-info"), "NOT_IN_GROUP")
  await expectApiError(() => api("memory"), "NOT_IN_GROUP")
  const gone = makeGroup("Old")
  inGroup(gone)
  dissolveGroup(gone.id, gone.updated)
  await expectApiError(() => api("group-board"), "GROUP_GONE")
  await expectApiError(() => api("memory-add", ["--text", "x"]), "GROUP_GONE")
})

it("history and search show what was said in the group, never status lines or another group's messages", async () => {
  const group = makeGroup()
  const other = makeGroup("Other")
  const [scout, writer] = group.members
  postBotMessage(group.id, "draft is in the folder", { author: scout as never, call: "r:1" })
  postBotMessage(group.id, "", { author: writer as never, status: "failed", fault: "engine" })
  postBotMessage(other.id, "secret from the other group", { author: scout as never, call: "r:2" })
  inGroup(group)
  const { messages } = (await api("group-history")) as { messages: { from: unknown; text: string }[] }
  expect(messages).toEqual([
    expect.objectContaining({ from: { name: "Scout", handle: "Scout" }, text: "draft is in the folder" }),
  ])
  expect(await api("group-search", ["--query", "secret"])).toEqual({ hits: [] })
  expect(await api("group-search", ["--query", "draft"])).toMatchObject({
    hits: [{ ref: "1", text: expect.stringContaining("draft") }],
  })
})

it("calling a member shares the wake limit with @name, and the board is signed by the caller", async () => {
  const group = makeGroup()
  inGroup(group)
  const woke: string[] = []
  callDeps.wakeMember = async (_g, peer) => void woke.push(peer.taskId)
  expect(await api("group-call", ["--member", "@Writer"])).toEqual({
    woken: true,
    member: { name: "Writer", handle: "Writer" },
  })
  takeWakes(group.id, 1, 10)
  expect(await api("group-call", ["--member", "Writer"])).toMatchObject({ woken: false })
  expect(woke).toEqual(["T-writer"])
  await expectApiError(() => api("group-call", ["--member", "Scout"]), "BAD_FLAG")
  expect(await api("group-board-add", ["--kind", "todo", "--text", "ship notes"])).toEqual({
    added: "b-1",
    already: null,
  })
  expect(await api("group-board")).toMatchObject({ items: [{ id: "b-1", by: { name: "Scout" } }] })
  expect(await api("group-board-done", ["--item", "b-1"])).toEqual({ done: "b-1" })
})

it("group-tasks lists only sessions started from this group, with their latest report", async () => {
  const group = makeGroup()
  inGroup(group)
  const from = (id: string) => ({ taskId: "T-scout", tabId: `grp-${id}`, group: { id, seq: 3, botId: "scout" } })
  tasks = [
    { id: "T-job", title: "fix build", status: "running", branch: "fix/build", dispatcher: from(group.id) },
    { id: "T-else", title: "elsewhere", status: "running", branch: "x", dispatcher: from(makeGroup("B").id) },
    {
      id: "T-mine",
      title: "private",
      status: "running",
      branch: "y",
      dispatcher: { taskId: "T-scout", tabId: "tab-1" },
    },
  ]
  expect(await api("group-tasks")).toEqual({
    tasks: [
      expect.objectContaining({
        taskId: "T-job",
        from: 3,
        by: { name: "Scout", handle: "Scout" },
        delivery: "reported",
      }),
    ],
  })
})

it("memory-add skips a fact already there, plain lines included", async () => {
  me = { taskId: "T-scout", tabId: "tab-1" }
  expect(await api("memory-add", ["--text", "likes tea"])).toMatchObject({ added: true })
  expect(await api("memory-add", ["--text", "ships on Friday"])).toMatchObject({ added: true })
  expect(await api("memory-add", ["--text", "- likes tea"])).toMatchObject({ added: false })
  expect(readBotFile("scout", "MEMORY.md")).toBe("likes tea\nships on Friday\n")
  expect(await api("memory-add", ["--text", "uses pnpm", "--topic", "tools"])).toMatchObject({ added: true })
  expect(readFileSync(join(botHome("scout"), "memory", "tools.md"), "utf8")).toBe("uses pnpm\n")
})

it("memory-save from a stale read overwrites nothing and keeps both texts, and the web save checks under the same lock", async () => {
  me = { taskId: "T-scout", tabId: "tab-1" }
  const { version } = (await api("memory")) as { version: string }
  await api("memory-add", ["--text", "written by a group"])
  await expectApiError(() => api("memory-save", ["--text", "my rewrite", "--expect", version]), "MEMORY_CHANGED")
  await expectApiError(() => api("memory-save", ["--text", "second rewrite", "--expect", version]), "MEMORY_CHANGED")
  expect(readBotFile("scout", "MEMORY.md")).toBe("written by a group\n")
  const conflicts = join(botHome("scout"), "memory", "conflicts")
  const kept = spawnSync("ls", [conflicts], { encoding: "utf8" }).stdout.trim().split("\n")
  expect(kept.map((name) => readFileSync(join(conflicts, name), "utf8")).sort()).toEqual([
    "my rewrite",
    "second rewrite",
  ])
  expect(writeBotFile("scout", "MEMORY.md", "web edit", undefined, "")).toEqual({ conflict: "written by a group\n" })
  const fresh = (await api("memory")) as { version: string }
  expect(await api("memory-save", ["--text", "merged\n", "--expect", fresh.version])).toMatchObject({ saved: true })
})

it("memory files and folders that link out of the bot's home are refused", async () => {
  me = { taskId: "T-scout", tabId: "tab-1" }
  const outside = mkdtempSync(join(tmpdir(), "rove-outside-"))
  try {
    writeFileSync(join(outside, "secret.md"), "outside")
    mkdirSync(join(botHome("scout"), "memory"), { recursive: true })
    symlinkSync(join(outside, "secret.md"), join(botHome("scout"), "memory", "leak.md"))
    await expectApiError(() => api("memory", ["--topic", "leak"]), "BAD_MEMORY")
    await expectApiError(() => api("memory-add", ["--topic", "leak", "--text", "x"]), "BAD_MEMORY")
    symlinkSync(outside, join(botHome("scout"), "memory", "conflicts"))
    const { version } = (await api("memory")) as { version: string }
    await api("memory-add", ["--text", "moved on"])
    await expectApiError(() => api("memory-save", ["--text", "stale", "--expect", version]), "BAD_MEMORY")
    expect(readFileSync(join(outside, "secret.md"), "utf8")).toBe("outside")
    await expectApiError(() => api("memory-add", ["--topic", "../x", "--text", "x"]), "BAD_MEMORY")
  } finally {
    rmSync(outside, { recursive: true, force: true })
  }
})

it("parallel writers from many processes, the web save among them, lose no fact", async () => {
  const script = `
    const { appendMemory, readBotFile, writeBotFile } = await import("@sma1lboy/rove-core/bots/bot-files.ts")
    const [who] = process.argv.slice(-1)
    for (let i = 0; i < 40; i++) {
      if (who === "web") {
        for (;;) {
          const now = readBotFile("scout", "MEMORY.md")
          if (writeBotFile("scout", "MEMORY.md", now + "web " + i + "\\n", undefined, now).conflict === undefined) break
        }
      } else appendMemory("scout", undefined, who + " " + i)
    }`
  const runs = await Promise.all(
    ["a", "b", "c", "d", "web"].map((who) =>
      spawnBun(["bun", "-e", script, who], { ...process.env, ROVE_HOME_DIR: home }),
    ),
  )
  expect(runs).toEqual([0, 0, 0, 0, 0])
  const lines = readBotFile("scout", "MEMORY.md").trim().split("\n")
  expect(lines).toHaveLength(200)
  expect(new Set(lines).size).toBe(200)
  expect(existsSync(join(botHome("scout"), "MEMORY.md"))).toBe(true)
})

function spawnBun(argv: string[], env: NodeJS.ProcessEnv) {
  return new Promise<number | null>((done) =>
    spawn(argv[0] as string, argv.slice(1), { env, stdio: "inherit" }).on("exit", done),
  )
}

it("a chat attaches only files the bot made in its group folder", () => {
  const folder = mkdtempSync(join(tmpdir(), "rove-group-folder-"))
  try {
    writeFileSync(join(folder, "chart.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    writeFileSync(join(folder, "AGENTS.md"), "rules")
    mkdirSync(join(folder, ".claude"))
    writeFileSync(join(folder, ".claude", "x.md"), "x")
    symlinkSync(join(botHome("scout"), "MEMORY.md"), join(folder, "mem.md"))
    const [shared] = shareFiles(["chart.png"], folder)
    expect(shared).toMatchObject({ name: "chart.png", kind: "image" })
    expect(readFileSync(shared?.path as string).length).toBe(8)
    for (const bad of ["AGENTS.md", ".claude/x.md", "mem.md", "../x", join(botHome("scout"), "SOUL.md")])
      expect(() => shareFiles([bad], folder)).toThrow()
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})
