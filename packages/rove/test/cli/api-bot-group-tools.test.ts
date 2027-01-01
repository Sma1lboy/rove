import { spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { selfDeps } from "@sma1lboy/rove-api/cli/api/bot-group/group-self.ts"
import { callDeps } from "@sma1lboy/rove-api/cli/api/bot-group/verbs-group.ts"
import { appendMemory, readBotFile, writeBotFile } from "@sma1lboy/rove-core/bots/bot-files.ts"
import { shareFiles } from "@sma1lboy/rove-core/bots/group-files.ts"
import { takeWakes } from "@sma1lboy/rove-core/bots/group-session.ts"
import { dissolveGroup, postBotMessage, saveGroup } from "@sma1lboy/rove-core/bots/group-store.ts"
import { type BotGroup, groupMembers } from "@sma1lboy/rove-core/bots/group.ts"
import { groupPages, withGroupPages } from "@sma1lboy/rove-core/bots/group/pages.ts"
import { botHome, createBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { OWNER_BACK } from "@sma1lboy/rove-daemon/daemon/automations/automation-event-contracts.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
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
        : name === "automation.list"
          ? { automations: [] }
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

const PNPM = ["--topic", "tools", "--type", "feedback", "--description", "use pnpm: never npm"]
const memoryFile = (name: string) => readFileSync(join(botHome("scout"), "memory", `${name}.md`), "utf8")

it("memory-add writes the memory and its index line together, and later text goes to the same file", async () => {
  me = { taskId: "T-scout", tabId: "tab-1" }
  await expectApiError(() => api("memory-add", ["--text", "a fact"]), "MISSING_FLAG")
  await expectApiError(() => api("memory-add", ["--text", "a fact", "--topic", "tools"]), "MISSING_FLAG")
  expect(await api("memory-add", ["--text", "Lockfile is pnpm's.", ...PNPM])).toMatchObject({
    added: true,
    index: { lines: 1 },
  })
  expect(readBotFile("scout", "MEMORY.md")).toBe("- [tools](memory/tools.md) — use pnpm: never npm\n")
  expect(memoryFile("tools")).toMatch(
    /^---\nname: tools\ndescription: "use pnpm: never npm"\ntype: feedback\nmodified: \d{4}-\S+Z\n---\n\nLockfile is pnpm's\.\n$/,
  )
  await expect(api("memory-add", ["--text", "again", ...PNPM])).rejects.toThrow("already exists")
  expect(await api("memory-add", ["--topic", "tools", "--text", "- CI too"])).toMatchObject({ added: true })
  expect(await api("memory-add", ["--topic", "tools", "--text", "CI too"])).toMatchObject({ added: false })
})

it("memory-edit changes or removes the one line that matches, and nothing when none or several do", async () => {
  me = { taskId: "T-scout", tabId: "tab-1" }
  const lines = "- use A for docs\n- use A for code\nlikes tea\nlikes tea with milk\n- parent\n  child\n"
  writeBotFile("scout", "MEMORY.md", lines)
  await expectApiError(() => api("memory-edit", ["--old", "use B", "--new", "x"]), "BAD_MEMORY")
  await expect(api("memory-edit", ["--old", "use A", "--new", "x"])).rejects.toThrow(
    /2 lines[\s\S]*1: - use A for docs[\s\S]*2: - use A for code/,
  )
  await expect(api("memory-edit", ["--old", "parent", "--new", ""])).rejects.toThrow("indented under")
  await expectApiError(() => api("memory-edit", ["--old", "A for docs"]), "BAD_FLAG")
  expect(readBotFile("scout", "MEMORY.md")).toBe(lines)

  expect(await api("memory-edit", ["--old", "A for docs", "--new", "use B for docs"])).toMatchObject({
    was: "- use A for docs",
    now: "- use B for docs",
  })
  expect(await api("memory-edit", ["--old", "likes tea", "--new", ""])).toMatchObject({ was: "likes tea", now: "" })
  expect(readBotFile("scout", "MEMORY.md")).toBe(
    "- use B for docs\n- use A for code\nlikes tea with milk\n- parent\n  child\n",
  )
  me = { taskId: "T-stranger", tabId: "tab-1" }
  await expectApiError(() => api("memory-edit", ["--old", "tea", "--new", ""]), "NOT_A_BOT")
  await expectApiError(() => api("memory-delete", ["--topic", "tools"]), "NOT_A_BOT")
})

it("a changed memory gets a new time and index hint, and a deleted one leaves the index", async () => {
  me = { taskId: "T-scout", tabId: "tab-1" }
  await api("memory-add", ["--text", "Lockfile is pnpm's.", ...PNPM])
  const path = join(botHome("scout"), "memory", "tools.md")
  writeFileSync(path, memoryFile("tools").replace(/modified: .*/, "modified: 2026-01-02T00:00:00.000Z"))
  writeFileSync(join(home, "new.md"), "description: use `bun`\n")
  await api("memory-edit", ["--topic", "tools", "--old", "description:", "--new-file", join(home, "new.md")])
  expect(memoryFile("tools")).not.toContain("2026-01-02")
  expect(readBotFile("scout", "MEMORY.md")).toBe("- [tools](memory/tools.md) — use `bun`\n")

  const fact = "- ships on Friday, see [tools](memory/tools.md)\n"
  writeBotFile("scout", "MEMORY.md", `${readBotFile("scout", "MEMORY.md")}${fact}`)
  expect(await api("memory-delete", ["--topic", "tools"])).toMatchObject({
    deleted: true,
    was: expect.stringContaining("Lockfile"),
    index: { lines: 1 },
  })
  expect(existsSync(path)).toBe(false)
  expect(readBotFile("scout", "MEMORY.md")).toBe(fact)
  await expectApiError(() => api("memory-delete", ["--topic", "tools"]), "BAD_MEMORY")
  await expectApiError(() => api("memory-delete", ["--topic", "open"]), "BAD_MEMORY")
})

it("a topic written with other capitals is the memory that is there, in MEMORY.md too, and Open is the open list", async () => {
  me = { taskId: "T-scout", tabId: "tab-1" }
  await api("memory-add", ["--text", "Lockfile is pnpm's.", ...PNPM])
  const file = join(botHome("scout"), "memory", "tools.md")
  expect(await api("memory-add", ["--topic", "Tools", "--text", "CI too"])).toMatchObject({ added: true, path: file })
  await api("memory-edit", ["--topic", "TOOLS", "--old", "description:", "--new", "description: new words"])
  expect(readBotFile("scout", "MEMORY.md")).toContain("new words")
  expect(await api("memory-delete", ["--topic", "Tools"])).toMatchObject({ deleted: true, path: file })
  expect(readBotFile("scout", "MEMORY.md")).not.toContain("tools.md")
  await expectApiError(() => api("memory-delete", ["--topic", "Open"]), "BAD_MEMORY")
  await api("memory-add", ["--topic", "Open", "--text", "send the invoice"])
  expect(await api("memory", ["--topic", "open"])).toMatchObject({ text: expect.stringContaining("(since ") })
})

it("an edited line in the open list keeps its dates and where it came from, and moves its reminder", async () => {
  me = { taskId: "T-scout", tabId: "tab-1" }
  const mark = "(since 2026-12-25 14:30; not before 2099-12-28 10:00; asked 1 on 2026-12-26 09:00)"
  const from = "; left in [another conversation](rove://session/T-x)"
  mkdirSync(join(botHome("scout"), "memory"), { recursive: true })
  writeFileSync(join(botHome("scout"), "memory", "open.md"), `- Essay; next: publish${from} ${mark}\n`)
  const calls: string[] = []
  const daemon = {
    request: async (name: string) => {
      calls.push(name)
      return {
        automations: [
          {
            id: "A1",
            schedule: "0 0 1 1 *",
            target: { taskId: "T-scout" },
            eventTriggers: [{ filter: { event: OWNER_BACK } }],
          },
        ],
      }
    },
  } as unknown as DaemonRpc
  const edit = (next: string) =>
    invokeVerb("memory-edit", ["--topic", "open", "--old", "Essay", "--new", next], { client: daemon })
  expect(await edit("Essay; next: send it")).toMatchObject({ now: `- Essay; next: send it${from} ${mark}` })
  expect(calls).toContain("automation.update")
  expect(await edit("")).toMatchObject({ now: "" })
  expect(calls).toContain("automation.delete")
})

it("a write near what a new conversation loads asks to shorten the index, and one over it is an error that still wrote", async () => {
  me = { taskId: "T-scout", tabId: "tab-1" }
  const fill = (n: number) =>
    writeBotFile("scout", "MEMORY.md", Array.from({ length: n }, (_, i) => `fact ${i}\n`).join(""))
  const add = (topic: string) =>
    api("memory-add", ["--topic", topic, "--type", "user", "--description", topic, "--text", topic])
  fill(158)
  expect(((await add("a")) as { index: object }).index).toEqual({ lines: 159, bytes: expect.any(Number) })
  expect(await add("b")).toMatchObject({ index: { lines: 160, notice: expect.stringContaining("near") } })
  fill(200)
  expect(await add("c")).toMatchObject({
    added: true,
    index: { lines: 201, error: expect.stringContaining("Rewrite") },
  })
  writeBotFile("scout", "MEMORY.md", "x\n")
  expect(await api("memory-edit", ["--old", "x", "--new", "y".repeat(26 * 1024)])).toMatchObject({
    index: { lines: 1, error: expect.stringContaining("26 KB") },
  })
})

it("memory-save from a stale read overwrites nothing and keeps both texts, and the web save checks under the same lock", async () => {
  me = { taskId: "T-scout", tabId: "tab-1" }
  const { version } = (await api("memory")) as { version: string }
  appendMemory("scout", undefined, "written by a group")
  await expectApiError(() => api("memory-save", ["--text", "my rewrite", "--expect", version]), "MEMORY_CHANGED")
  await expectApiError(() => api("memory-save", ["--text", "second rewrite", "--expect", version]), "MEMORY_CHANGED")
  expect(readBotFile("scout", "MEMORY.md")).toBe("written by a group\n")
  const conflicts = join(botHome("scout"), "memory", "conflicts")
  const kept = spawnSync("ls", [conflicts], { encoding: "utf8" }).stdout.trim().split("\n")
  expect(kept.map((name) => readFileSync(join(conflicts, name), "utf8")).sort()).toEqual([
    "my rewrite",
    "second rewrite",
  ])
  expect(writeBotFile("scout", "MEMORY.md", "web edit", undefined, "")).toEqual({
    conflict: "written by a group\n",
  })
  const fresh = (await api("memory")) as { version: string }
  expect(await api("memory-save", ["--text", "merged\n", "--expect", fresh.version])).toMatchObject({ saved: true })
})

it("memory-save makes no new memory: it names memory-add, which also writes the index line", async () => {
  me = { taskId: "T-scout", tabId: "tab-1" }
  const { version } = (await api("memory", ["--topic", "fresh"])) as { version: string }
  const save = () => api("memory-save", ["--topic", "fresh", "--text", "x", "--expect", version])
  await expect(save()).rejects.toThrow("memory-add --topic fresh")
  expect(existsSync(join(botHome("scout"), "memory", "fresh.md"))).toBe(false)
})

it("a line of the open list that was saved is reported as saved, whatever happens to its reminder", async () => {
  me = { taskId: "T-scout", tabId: "tab-1" }
  let cuts = 1
  const calls: string[] = []
  const daemon = {
    request: async (name: string) => {
      if (cuts-- > 0) throw new Error("daemon connection closed")
      calls.push(name)
      return { automations: [] }
    },
  } as unknown as DaemonRpc
  const add = (text: string) => invokeVerb("memory-add", ["--topic", "open", "--text", text], { client: daemon })
  expect(await add("send the invoice")).not.toHaveProperty("reminderError")
  expect(calls).toContain("automation.create")
  cuts = Number.POSITIVE_INFINITY
  expect(await add("call the bank")).toMatchObject({ added: true, reminderError: "daemon connection closed" })
  expect(memoryFile("open")).toContain("call the bank")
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
    appendMemory("scout", undefined, "moved on")
    await expectApiError(() => api("memory-save", ["--text", "stale", "--expect", version]), "BAD_MEMORY")
    expect(readFileSync(join(outside, "secret.md"), "utf8")).toBe("outside")
    await expectApiError(() => api("memory-add", ["--topic", "../x", "--text", "x"]), "BAD_MEMORY")
  } finally {
    rmSync(outside, { recursive: true, force: true })
  }
})

it("parallel writers from many processes, the web save among them, lose no fact", async () => {
  const script = `
    const { appendMemory, editMemory, readBotFile, writeBotFile } = await import("@sma1lboy/rove-core/bots/bot-files.ts")
    const { editLine } = await import("@sma1lboy/rove-core/bots/home/memory-lines.ts")
    const [who] = process.argv.slice(-1)
    for (let i = 0; i < 40; i++) {
      if (who === "web") {
        for (;;) {
          const now = readBotFile("scout", "MEMORY.md")
          if (writeBotFile("scout", "MEMORY.md", now + "web " + i + "\\n", undefined, now).conflict === undefined) break
        }
      } else if (who.startsWith("edit")) editMemory("scout", undefined, (t) => editLine(t, who + " " + i + " old", who + " " + i).text)
      else appendMemory("scout", undefined, who + " " + i)
    }`
  writeBotFile(
    "scout",
    "MEMORY.md",
    ["edit1", "edit2"].flatMap((who) => Array.from({ length: 40 }, (_, i) => `${who} ${i} old\n`)).join(""),
  )
  const runs = await Promise.all(
    ["a", "b", "edit1", "edit2", "web"].map((who) =>
      spawnBun(["bun", "-e", script, who], { ...process.env, ROVE_HOME_DIR: home }),
    ),
  )
  expect(runs).toEqual([0, 0, 0, 0, 0])
  const lines = readBotFile("scout", "MEMORY.md").trim().split("\n")
  expect(lines).toHaveLength(200)
  expect(lines.filter((line) => line.includes("old"))).toEqual([])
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

it("a page shown from a group goes with the bot's next message there, also one made in the group's folder", async () => {
  const group = makeGroup()
  inGroup(group)
  const folder = join(home, "draft")
  mkdirSync(join(folder, "site"), { recursive: true })
  writeFileSync(join(folder, "site/index.html"), "<p>hi")
  writeFileSync(join(home, "private.html"), "<p>no")
  vi.stubEnv("ROVE_TASK_ID", "T-scout")
  vi.stubEnv("ROVE_TAB_ID", `grp-${group.id}`)
  const cwd = vi.spyOn(process, "cwd").mockReturnValue(folder)
  const asked: unknown[] = []
  const daemon = {
    request: async (name: string, payload: { taskId: string }) => {
      if (name === "task.get") return { task: { id: payload.taskId, worktreePath: botHome("scout") } }
      if (name !== "panel.show") return {}
      asked.push(payload)
      return { target: payload, shown: 0, phones: 0, remembered: 0, viewers: [], note: "kept" }
    },
  } as unknown as DaemonRpc
  const show = (...args: string[]) => invokeVerb("panel-show", ["--view", "browser", ...args], { client: daemon })
  try {
    const page = (await show("--path", "site")) as { note: string; target: { path: string } }
    expect(page.target.path).toMatch(/draft\/site\/index\.html$/)
    expect(page.note).toContain("your next message in the group")
    expect(asked).toEqual([])
    await expectApiError(() => show("--path", "../private.html"), "BAD_FLAG")
    await show("--url", "http://localhost:3000/")
    expect(asked).toEqual([{ taskId: "T-scout", view: "browser", url: "http://localhost:3000/" }])

    const me = { groupId: group.id, taskId: "T-scout" }
    const post = (text: string) => withGroupPages(me, text, (pages) => pages?.map((p) => p.url ?? p.path))
    expect(post("[react 👌]")).toBeUndefined()
    expect(() =>
      withGroupPages(me, "x", () => {
        throw new Error("not posted")
      }),
    ).toThrow()
    expect(post("Here it is")).toEqual([page.target.path, "http://localhost:3000/"])
    expect(groupPages(group.id, "T-scout")).toEqual([])
    expect(post("Anything else?")).toBeUndefined()

    vi.stubEnv("ROVE_TAB_ID", "tab-1")
    await show("--url", "http://localhost:3000/")
    expect(groupPages(group.id, "T-scout")).toEqual([])
  } finally {
    cwd.mockRestore()
    vi.unstubAllEnvs()
  }
})
