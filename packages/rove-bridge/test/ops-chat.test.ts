import { afterAll, afterEach, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { readBotFile, writeBotFile } from "@sma1lboy/rove-core/bots/bot-files.ts"
import { botSessionArchived, botSessionRenamed } from "@sma1lboy/rove-core/bots/session.ts"
import { botHome, botTrashDir, createBot, getBot, listBots, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import { headlessControlPath, headlessLivePath } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { patchStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { terminalTabsKey } from "@sma1lboy/rove-core/state/tabs-persistence.ts"
import { switchDeps } from "../src/ops/bots/bot-engine-switch.ts"
import { chatDeps, chatOps } from "../src/ops/bots/chat.ts"
import { tabEngineOps } from "../src/ops/session/tab-engine.ts"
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

const run = (op: string, args: Record<string, unknown>) => chatOps[op]?.run(args, { api: fakeApi().api })

test("a bot's soul and memory are read and saved through its session, and no other file or task is", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-chat-ops-"))
  process.env.ROVE_HOME_DIR = home
  createBot({ name: "Alfred" })
  updateBot("alfred", { taskId: "T-BOT", look: null })

  const read = (await run("bots.files", { taskId: "T-BOT" })) as { files: Record<string, string> }
  expect(Object.keys(read.files)).toEqual(["SOUL.md", "MEMORY.md"])
  expect(read.files["SOUL.md"]).toContain("I am Alfred")

  await run("bots.fileSave", { taskId: "T-BOT", file: "MEMORY.md", text: "- reads the brief on Lark\n" })
  await expect(
    run("bots.fileSave", { taskId: "T-BOT", file: "MEMORY.md", expected: "", text: "stale draft" }),
  ).resolves.toEqual({ conflict: "- reads the brief on Lark\n" })
  await run("bots.fileSave", { taskId: "T-BOT", file: "SOUL.md", expected: read.files["SOUL.md"], text: "" })
  expect(await run("bots.files", { taskId: "T-BOT" })).toEqual({
    files: { "SOUL.md": "", "MEMORY.md": "- reads the brief on Lark\n" },
  })

  await expect(run("bots.fileSave", { taskId: "T-BOT", file: "AGENTS.md", text: "x" })).rejects.toThrow("file must be")
  await expect(run("bots.files", { taskId: "T-OTHER" })).rejects.toThrow("not a bot's session")

  expect(await run("bots.avatar", { taskId: "T-BOT" })).toEqual({ id: "alfred", images: {} })
  await run("bots.lookSet", { taskId: "T-BOT", look: { hair: "bob", color: "#f58a4b", acc: ["glasses"] } })
  mkdirSync(join(botHome("alfred"), "avatar"))
  writeFileSync(join(botHome("alfred"), "avatar", "idle.svg"), "<svg/>")
  writeFileSync(join(botHome("alfred"), "avatar", "asleep.svg"), "<svg/>")
  expect(await run("bots.avatar", { taskId: "T-BOT" })).toEqual({
    id: "alfred",
    images: {
      idle: `data:image/svg+xml;base64,${Buffer.from("<svg/>").toString("base64")}`,
      asleep: `data:image/svg+xml;base64,${Buffer.from("<svg/>").toString("base64")}`,
    },
    look: { hair: "bob", color: "#f58a4b", acc: ["glasses"] },
  })
  await expect(run("bots.lookSet", { taskId: "T-BOT", look: { hair: "../x" } })).rejects.toThrow(
    'look: no hair "../x"; pick from: short, long',
  )
  const many = [
    "glasses",
    "headphones",
    "cap",
    "bow",
    "cat",
    "crown",
    "scarf",
    "star",
    "sunglasses",
    "beret",
    "mask",
    "beanie",
    "bunny",
    "flower",
    "halo",
    "bowtie",
    "bear",
    "sprout",
    "pins",
    "party",
    "cherries",
    "drops",
  ]
  const look = { hair: "bun", color: "#13a4bc", acc: many }
  await run("bots.lookSet", { taskId: "T-BOT", look })
  expect(getBot("alfred")?.look).toEqual(look)
  await expect(run("bots.lookSet", { taskId: "T-BOT", look: { acc: [...many, "extra"] } })).rejects.toThrow(
    'no acc "extra"',
  )
  await run("bots.lookSet", { taskId: "T-BOT", look: null })
  expect(getBot("alfred")?.look).toBeUndefined()
})

test("saving SOUL.md starts no turn, running or not: the bot learns of it with its next message", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-chat-ops-"))
  process.env.ROVE_HOME_DIR = home
  createBot({ name: "Alfred" })
  updateBot("alfred", { taskId: "T-BOT" })
  const { api, calls } = fakeApi()
  const save = () =>
    chatOps["bots.fileSave"]?.run({ taskId: "T-BOT", file: "SOUL.md", text: "Say PINEAPPLE.\n" }, { api })
  const sends = () => calls.filter((c) => "verb" in c && c.verb === "send")

  await save()
  expect(sends()).toHaveLength(0)

  mkdirSync(join(home, ".rove", "headless-live"), { recursive: true })
  writeFileSync(headlessLivePath("T-BOT", "tab-1"), JSON.stringify({ pid: process.pid, engine: "claude" }))
  await save()
  expect(readBotFile("alfred", "SOUL.md")).toBe("Say PINEAPPLE.\n")
  expect(sends()).toHaveLength(0)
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
    expect(await create({ name: "Scout", prompt: "Watch my pull requests.", hello: "hi" })).toMatchObject({
      taskId: "T-NEW",
    })
    expect(readBotFile("scout", "SOUL.md")).toContain("## What I am for\n\nWatch my pull requests.")
    expect(getBot("scout")).toMatchObject({ engine: "claude", taskId: "T-NEW" })

    expect(await create({ template: "rove", hello: "hi" })).toMatchObject({ taskId: "T-NEW" })
    expect(readBotFile("rove", "SOUL.md")).toContain("rove api list")
    await create({ template: "rove", hello: "hi" })
    expect(calls.filter((c) => "verb" in c && c.verb === "send")).toHaveLength(2)
    await expect(create({ name: "Scout" })).rejects.toThrow("already exists")
  } finally {
    chatDeps.claude = found
  }
})

test("creating a bot with Codex needs no Claude install and rejects terminal-only engines", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-chat-ops-"))
  process.env.ROVE_HOME_DIR = home
  const found = chatDeps.claude
  const { api, calls } = fakeApi({ "task.openDir": { taskId: "T-CODY" } })
  const create = (engine: string) => chatOps["bots.create"]?.run({ name: "Cody", engine }, { api })
  try {
    chatDeps.claude = async () => {
      throw new Error("not installed")
    }
    await expect(create("gemini")).rejects.toThrow("engine must be one of")
    expect(getBot("cody")).toBeNull()
    await create("codex")
    expect(getBot("cody")).toMatchObject({ engine: "codex", taskId: "T-CODY" })
    expect(calls).toContainEqual({
      rpc: "task.setCommand",
      payload: { taskId: "T-CODY", vendor: "codex", command: expect.stringContaining("_headless codex") },
    })
  } finally {
    chatDeps.claude = found
  }
})

test("deleting a bot removes its routine and its session and moves its home to the trash, and only through its own session", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-chat-ops-"))
  process.env.ROVE_HOME_DIR = home
  createBot({ name: "Alfred" })
  updateBot("alfred", { taskId: "T-BOT", wake: "A-1" })
  createBot({ name: "Scout" })
  const { api, calls } = fakeApi({
    "task.list": () => ({ tasks: [{ id: "T-BOT" }] }),
    "automation.list": () => ({
      automations: [{ id: "R-MINE", target: { taskId: "T-BOT", tabId: "tab-1" } }, { id: "R-ELSE" }],
    }),
  })
  const del = (taskId: string) => chatOps["bots.delete"]?.run({ taskId }, { api })

  await expect(del("T-OTHER")).rejects.toThrow("not a bot's session")
  expect(calls).toEqual([])

  writeFileSync(join(botHome("alfred"), "MEMORY.md"), "likes tea\n")
  const { trash } = (await del("T-BOT")) as { trash: string }
  expect(calls).toContainEqual({ rpc: "automation.delete", payload: { id: "A-1" } })
  expect(calls).toContainEqual({ rpc: "automation.delete", payload: { id: "R-MINE" } })
  expect(calls).not.toContainEqual({ rpc: "automation.delete", payload: { id: "R-ELSE" } })
  expect(JSON.parse(readFileSync(join(trash, "routines.json"), "utf8"))).toMatchObject([{ id: "R-MINE" }])
  expect(calls).toContainEqual({ rpc: "task.delete", payload: { taskId: "T-BOT" } })
  expect(getBot("alfred")).toBeNull()
  expect(existsSync(botHome("alfred"))).toBe(false)
  expect(trash.startsWith(join(botTrashDir(), "alfred-"))).toBe(true)
  expect(readFileSync(join(trash, "MEMORY.md"), "utf8")).toBe("likes tea\n")
  expect(JSON.parse(readFileSync(join(trash, "bot.json"), "utf8"))).not.toHaveProperty("taskId")
  expect(listBots().map((bot) => bot.id)).toEqual(["scout"])
  expect(createBot({ name: "Alfred" }).id).toBe("alfred")
})

test("renaming a bot's session renames the bot everywhere its name is read, and hiding it stops its check-ins", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-chat-ops-"))
  process.env.ROVE_HOME_DIR = home
  createBot({ name: "Alfred" })
  updateBot("alfred", { taskId: "T-BOT", wake: "A-1" })
  const sent: unknown[] = []
  const client = { request: async (name: string, payload?: unknown) => void sent.push({ name, payload }) as never }

  await botSessionRenamed(client, "T-OTHER", "Nobody")
  expect(getBot("alfred")?.name).toBe("Alfred")

  await botSessionRenamed(client, "T-BOT", " Jeeves ")
  expect(getBot("alfred")?.name).toBe("Jeeves")
  expect(existsSync(botHome("alfred"))).toBe(true)
  expect(readFileSync(join(botHome("alfred"), "AGENTS.md"), "utf8")).toContain("You are Jeeves,")
  expect(readBotFile("alfred", "SOUL.md")).toContain("I am Jeeves.")
  expect(sent).toEqual([{ name: "automation.update", payload: { id: "A-1", name: "Jeeves check-in" } }])

  writeBotFile("alfred", "SOUL.md", "I am the butler.\n")
  await botSessionRenamed(client, "T-BOT", "Wooster")
  expect(readBotFile("alfred", "SOUL.md")).toBe("I am the butler.\n")
})

test("hiding a bot pauses its check-in and showing it again resumes the same conversation, keeping a check-in the owner turned off off", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-chat-ops-"))
  process.env.ROVE_HOME_DIR = home
  createBot({ name: "Alfred" })
  updateBot("alfred", { taskId: "T-BOT", wake: "A-1" })
  let enabled = true
  const sent: unknown[] = []
  const client = {
    request: async (name: string, payload?: unknown) => {
      if (name === "automation.list") return { automations: [{ id: "A-1", enabled }] } as never
      sent.push({ name, payload })
      return {} as never
    },
  }
  const revived: string[] = []
  const revive = (id: string) => void revived.push(id)
  const hide = (archived: boolean) => botSessionArchived(client, "T-BOT", archived, revive)

  await hide(true)
  enabled = false
  await hide(false)
  expect(sent).toEqual([
    { name: "automation.update", payload: { id: "A-1", enabled: false } },
    { name: "automation.update", payload: { id: "A-1", enabled: true } },
  ])
  expect(revived).toEqual(["T-BOT"])

  sent.length = 0
  await hide(true)
  await hide(false)
  expect(sent).toEqual([])
  expect(getBot("alfred")?.wakeHidden).toBeUndefined()
})

test("a bot moves to another headless engine in a fresh conversation on its tab, and only headless engines are offered", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-chat-ops-"))
  process.env.ROVE_HOME_DIR = home
  createBot({ name: "Cody", engine: "claude" })
  updateBot("cody", { taskId: "T-BOT" })
  const { api, calls, tabs } = fakeApi({ "task.list": () => ({ tasks: [{ id: "T-BOT", vendor: "claude" }] }) })
  const op = (name: string, args: Record<string, unknown>) => chatOps[name]?.run(args, { api })
  expect(await op("bots.engines", {})).toMatchObject({
    defaultEngine: "claude",
    engines: ["claude", "codex", "antigravity"],
  })
  await expect(op("bots.setEngine", { taskId: "T-BOT", tabId: "tab-1", engine: "gemini" })).rejects.toThrow()

  await op("bots.setEngine", { taskId: "T-BOT", tabId: "tab-1", engine: "codex" })
  expect(getBot("cody")?.engine).toBe("codex")
  const set = calls.find((c) => "rpc" in c && c.rpc === "task.setCommand") as { payload: Record<string, unknown> }
  expect(set.payload).toMatchObject({ taskId: "T-BOT", vendor: "codex" })
  expect(String(set.payload.command)).toContain("_headless codex")
  const patch = calls.find((c) => "rpc" in c && c.rpc === "tabs.apply") as {
    payload: { ops: { op: string; unset?: string[] }[] }
  }
  expect(patch.payload.ops.find((o) => o.op === "patch")?.unset).toContain("sessionId")
  expect(tabs("T-BOT")?.tabs).toEqual([expect.objectContaining({ id: "tab-1", kind: "engine" })])
  expect(tabs("T-BOT")?.tabs[0]).not.toHaveProperty("sessionId")
  expect(calls.at(-1)).toMatchObject({ verb: "tab-revive" })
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

test("a connector turned off for a bot is kept, written into its rules, and comes back when turned on", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-chat-ops-"))
  process.env.ROVE_HOME_DIR = home
  createBot({ name: "Alfred" })
  updateBot("alfred", { taskId: "T-BOT" })
  const rules = () => readFileSync(join(botHome("alfred"), "AGENTS.md"), "utf8")

  expect(await run("bots.connectorSet", { taskId: "T-BOT", id: "github", on: false })).toEqual({ off: ["github"] })
  expect(((await run("bots.avatar", { taskId: "T-BOT" })) as { off: string[] }).off).toEqual(["github"])
  expect(rules()).toContain("turned these off for you: GitHub")

  expect(await run("bots.connectorSet", { taskId: "T-BOT", id: "github", on: true })).toEqual({ off: [] })
  expect(getBot("alfred")?.off).toBeUndefined()
  expect(rules()).not.toContain("turned these off")
  await expect(run("bots.connectorSet", { taskId: "T-BOT", id: "lark", on: false })).rejects.toThrow()
})

test("bots.setModel persists the model, pushes live control when running, and clears on engine switch", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-chat-ops-"))
  process.env.ROVE_HOME_DIR = home
  createBot({ name: "Cody", engine: "claude" })
  updateBot("cody", { taskId: "T-BOT" })
  const { api, calls } = fakeApi({
    "task.list": () => ({
      tasks: [
        {
          id: "T-BOT",
          vendor: getBot("cody")?.engine ?? "claude",
          model: getBot("cody")?.model === "claude-sonnet-5-5" ? undefined : "claude-opus-5-5",
        },
      ],
    }),
  })
  const op = (name: string, args: Record<string, unknown>) => chatOps[name]?.run(args, { api })
  const setVendorCalls = () =>
    calls.filter(
      (c): c is { rpc: string; payload: Record<string, unknown> } => "rpc" in c && c.rpc === "task.setVendor",
    )

  expect(await op("bots.setModel", { taskId: "T-BOT", tabId: "tab-1", model: "claude-sonnet-5-5" })).toEqual({
    model: "claude-sonnet-5-5",
    live: false,
  })
  expect(getBot("cody")?.model).toBe("claude-sonnet-5-5")
  expect(setVendorCalls().at(-1)?.payload).toEqual({
    taskId: "T-BOT",
    vendor: "claude",
    model: "claude-sonnet-5-5",
  })

  const livePath = headlessLivePath("T-BOT", "tab-1")
  mkdirSync(join(home, ".rove", "headless-live"), { recursive: true })
  writeFileSync(livePath, JSON.stringify({ pid: process.pid, engine: "claude", working: false }))
  expect(await op("bots.setModel", { taskId: "T-BOT", tabId: "tab-1", model: "claude-opus-5-5" })).toEqual({
    model: "claude-opus-5-5",
    live: true,
  })
  const control = readFileSync(headlessControlPath("T-BOT", "tab-1"), "utf8").trim()
  expect(JSON.parse(control)).toEqual({ op: "model", model: "claude-opus-5-5" })

  rmSync(livePath, { force: true })
  await op("bots.setEngine", { taskId: "T-BOT", tabId: "tab-1", engine: "antigravity" })
  expect(getBot("cody")?.engine).toBe("antigravity")
  expect(getBot("cody")?.model).toBeUndefined()
  expect(setVendorCalls().at(-1)?.payload).toEqual({
    taskId: "T-BOT",
    vendor: "antigravity",
    model: "",
  })

  const edited = updateBot("cody", { engine: "codex", model: "gpt-6.2-sol" })
  const synced = fakeApi({
    "task.list": () => ({
      tasks: [{ id: "T-BOT", vendor: "antigravity", model: "gpt-6.2-sol" }],
    }),
  })
  const { ensureBotSession } = await import("@sma1lboy/rove-core/bots/session.ts")
  await ensureBotSession({ request: synced.api.rpc.bind(synced.api) }, edited)
  expect(synced.calls.find((c) => "rpc" in c && c.rpc === "task.setVendor")).toEqual({
    rpc: "task.setVendor",
    payload: { taskId: "T-BOT", vendor: "codex", model: "gpt-6.2-sol" },
  })
})

test("session.model resolves live > configured > session history > engine default", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-chat-ops-"))
  process.env.ROVE_HOME_DIR = home
  const origHistory = chatDeps.historyModel
  let taskState: Record<string, unknown> = { id: "T-BOT", vendor: "claude", worktreePath: join(home, "bot") }
  let historyValue: string | null = null
  const { api } = fakeApi({ "task.get": () => ({ task: taskState }) })
  const op = (args: Record<string, unknown>) => chatOps["session.model"]?.run(args, { api })
  try {
    chatDeps.historyModel = async () => historyValue

    expect(await op({ taskId: "T-BOT", tabId: "tab-1" })).toEqual({
      engine: "claude",
      model: null,
      source: "default",
      models: null,
    })

    const livePath = headlessLivePath("T-BOT", "tab-1")
    mkdirSync(join(home, ".rove", "headless-live"), { recursive: true })
    writeFileSync(livePath, JSON.stringify({ pid: process.pid, engine: "claude", working: false, model: null }))
    historyValue = "claude-opus-5-5"
    expect(await op({ taskId: "T-BOT", tabId: "tab-1" })).toEqual({
      engine: "claude",
      model: "claude-opus-5-5",
      source: "history",
      models: null,
    })

    taskState = { ...taskState, model: "claude-sonnet-5-5" }
    expect(await op({ taskId: "T-BOT", tabId: "tab-1" })).toEqual({
      engine: "claude",
      model: "claude-sonnet-5-5",
      source: "configured",
      models: null,
      pinned: "claude-sonnet-5-5",
    })

    const models = [{ id: "claude-fable-5-2", label: "Fable 5.2" }]
    writeFileSync(
      livePath,
      JSON.stringify({ pid: process.pid, engine: "claude", working: false, model: "claude-fable-5-2", models }),
    )
    expect(await op({ taskId: "T-BOT", tabId: "tab-1" })).toEqual({
      engine: "claude",
      model: "claude-fable-5-2",
      source: "live",
      models,
      pinned: "claude-sonnet-5-5",
    })
  } finally {
    chatDeps.historyModel = origHistory
  }
})

test("session.model reads what the tab itself was told to run on, before its session's settings", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-chat-ops-"))
  process.env.ROVE_HOME_DIR = home
  const task = { id: "T-1", vendor: "claude", model: "opus", modelEffort: "low" }
  const { api } = fakeApi({ "task.get": () => ({ task }) })
  patchStateFile({
    [terminalTabsKey("T-1")]: {
      tabs: [
        { kind: "engine", id: "tab-1", ordinal: 1, vendor: "claude" },
        { kind: "engine", id: "tab-2", ordinal: 2, vendor: "claude", model: "sonnet", modelEffort: "high" },
      ],
      activeId: "tab-1",
      nextOrdinal: 3,
    },
  })
  const op = (tabId: string) => chatOps["session.model"]?.run({ taskId: "T-1", tabId }, { api })
  expect(await op("tab-1")).toMatchObject({ model: "opus", effort: "low", pinned: "opus" })
  expect(await op("tab-2")).toMatchObject({ model: "sonnet", effort: "high", pinned: "sonnet" })
})

test("a session's change answers once it is held, and session.model names it until it is in use", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-chat-ops-"))
  process.env.ROVE_HOME_DIR = home
  const held = (id: string, restart: object, extra: object = {}) => ({ id, tabId: "tab-1", restart, ...extra })
  let holds = true
  const { api, calls } = fakeApi({
    "task.get": () => ({ task: { id: "T-1", vendor: "claude", model: "opus" } }),
    "queue.add": () => (holds ? { queued: true, item: { id: "q-4" } } : { queued: false }),
    "queue.list": () => ({
      items: [
        held("q-1", { model: "nope" }, { unsure: true }),
        held("q-2", { model: "sonnet", effort: "low" }),
        held("q-3", { model: "haiku" }),
        { ...held("q-4", { model: "fable" }), tabId: "tab-2" },
      ],
    }),
  })
  const at = { taskId: "T-1", tabId: "tab-1" }
  const change = (args: object) => tabEngineOps["tab.setEngine"]?.run({ ...at, ...args }, { api })
  expect(await change({ model: "haiku" })).toMatchObject({ applied: "after-turn", queueId: "q-4" })
  const payload = { ...at, text: "Switch to haiku", restart: { model: "haiku" }, held: true }
  expect(calls).toEqual([{ rpc: "queue.add", payload }])
  expect(await chatOps["session.model"]?.run(at, { api })).toMatchObject({
    pinned: "opus",
    next: { model: "haiku", effort: "low" },
  })
  holds = false
  await change({ effort: "high" })
  expect(calls.at(-1)).toMatchObject({ verb: "tab-engine", argv: ["--task-id=T-1", "--tab=tab-1", "--effort=high"] })
})

test("bots.setCompactWindow persists the window, pushes it live, reads back through session.model, and clears", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-chat-ops-"))
  process.env.ROVE_HOME_DIR = home
  createBot({ name: "Cody", engine: "claude" })
  updateBot("cody", { taskId: "T-BOT" })
  const { api } = fakeApi({ "task.get": () => ({ task: { id: "T-BOT", vendor: "claude", model: "claude-opus-5-5" } }) })
  const op = (name: string, args: Record<string, unknown>) => chatOps[name]?.run(args, { api })

  await expect(op("bots.setCompactWindow", { taskId: "T-BOT", window: 5000 })).rejects.toThrow()
  expect(await op("bots.setCompactWindow", { taskId: "T-BOT", window: 1_000_000 })).toEqual({
    window: 1_000_000,
    live: false,
  })
  expect(getBot("cody")?.compactWindow).toBe(1_000_000)
  expect(await op("session.model", { taskId: "T-BOT" })).toMatchObject({ compactWindow: 1_000_000 })

  mkdirSync(join(home, ".rove", "headless-live"), { recursive: true })
  writeFileSync(headlessLivePath("T-BOT", "tab-1"), JSON.stringify({ pid: process.pid, engine: "claude" }))
  expect(await op("bots.setCompactWindow", { taskId: "T-BOT", tabId: "tab-1", window: null })).toEqual({
    window: null,
    live: true,
  })
  expect(JSON.parse(readFileSync(headlessControlPath("T-BOT", "tab-1"), "utf8").trim())).toEqual({
    op: "compactWindow",
    window: null,
  })
  expect(getBot("cody")?.compactWindow).toBeUndefined()
})
