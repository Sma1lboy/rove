import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { botChats, botOfTask, editChats } from "@sma1lboy/rove-core/bots/home/chats.ts"
import { refreshBots, removeBot } from "@sma1lboy/rove-core/bots/session.ts"
import { botHome, createBot, getBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import { MAGPIE_ENGINE } from "@sma1lboy/rove-core/engine/core/magpie-bot.ts"
import { sessionDeps, sessionOps } from "../src/ops/bots/bot-session-ops.ts"
import { fakeApi } from "./task-ops-harness.ts"

const before = process.env.ROVE_HOME_DIR
let home = ""

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-bot-chats-"))
  process.env.ROVE_HOME_DIR = home
  createBot({ name: "Cody", engine: "codex" })
  updateBot("cody", { taskId: "T-BOT", model: "gpt-6", wake: "r-wake" })
})

afterEach(() => {
  if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = before
  rmSync(home, { recursive: true, force: true })
})

const daemon = (connector: () => unknown = () => ({})) => {
  let made = 0
  return fakeApi({
    "task.list": () => ({ tasks: [{ id: "T-BOT", vendor: "codex" }] }),
    "task.spawn": () => ({ taskId: `T-CHAT-${++made}` }),
    "task.connector": connector,
  })
}
const open = (api: unknown, args = {}) =>
  sessionOps["bots.chatNew"]?.run({ taskId: "T-BOT", title: "Trip", ...args }, { api } as never)

test("a new conversation is the same bot in the same home, with its own engine and model", async () => {
  const { api, calls } = daemon()
  expect(await open(api)).toEqual({ taskId: "T-CHAT-1" })
  expect(await open(api, { engine: "claude", model: "opus" })).toEqual({ taskId: "T-CHAT-2" })
  const spawned = calls.flatMap((c) => ("rpc" in c && c.rpc === "task.spawn" ? [c.payload] : []))
  expect(spawned).toMatchObject([
    { parentTaskId: "T-BOT", worktree: false, title: "Trip", vendor: "codex", model: "gpt-6" },
    { parentTaskId: "T-BOT", worktree: false, vendor: "claude", model: "opus" },
  ])
  expect(calls).toContainEqual({ rpc: "task.connector", payload: { taskId: "T-CHAT-1", connector: "bot-chat" } })
  expect(botOfTask("T-CHAT-1")).toMatchObject({ id: "cody", chat: true, engine: "codex", model: "gpt-6" })
  expect(botOfTask("T-CHAT-2")).toMatchObject({ id: "cody", chat: true, engine: "claude", model: "opus" })
  expect(botOfTask("T-CHAT-1")?.wake).toBeUndefined()
  expect(getBot("cody")).toMatchObject({ taskId: "T-BOT", engine: "codex", model: "gpt-6", wake: "r-wake" })
  expect(await sessionOps["bots.chatNew"]?.run({ taskId: "T-CHAT-1", title: "More" }, { api } as never)).toEqual({
    taskId: "T-CHAT-3",
  })
  expect(readFileSync(join(botHome("cody"), "AGENTS.md"), "utf8")).toContain("rove api bot-chat")
})

test("a conversation that could not be set up leaves nothing behind, and a paused bot opens none", async () => {
  const { api, calls } = daemon(() => {
    throw new Error("no")
  })
  await expect(open(api)).rejects.toThrow("no")
  expect(calls).toContainEqual({ rpc: "task.delete", payload: { taskId: "T-CHAT-1" } })
  expect(botChats(getBot("cody") as never)).toEqual([])
  updateBot("cody", { paused: true })
  await expect(open(daemon().api)).rejects.toThrow("paused")
})

test("a hidden bot opens no conversation, and a Magpie pick is checked against what Magpie offers", async () => {
  const hidden = fakeApi({ "task.list": () => ({ tasks: [{ id: "T-BOT", vendor: "codex", archived: true }] }) })
  await expect(open(hidden.api)).rejects.toMatchObject({ code: "TASK_ARCHIVED" })
  expect(hidden.calls.some((c) => "rpc" in c && c.rpc === "task.spawn")).toBe(false)
  const real = sessionDeps.magpie
  sessionDeps.magpie = async () => ({ ready: true, models: [{ id: "glm" }] }) as never
  try {
    const { api } = daemon()
    await expect(open(api, { engine: MAGPIE_ENGINE, model: "gone" })).rejects.toThrow("doesn't offer gone")
    await open(api, { engine: MAGPIE_ENGINE, model: "glm" })
    expect(botOfTask("T-CHAT-1")).toMatchObject({ engine: MAGPIE_ENGINE, model: "glm" })
  } finally {
    sessionDeps.magpie = real
  }
})

test("a conversation whose creation was cut short is marked as the bot's at the next refresh", async () => {
  editChats("cody", () => [{ taskId: "T-CUT", engine: "codex" }])
  const { api, calls } = fakeApi({ "task.list": () => ({ tasks: [{ id: "T-BOT" }, { id: "T-CUT" }] }) })
  await refreshBots({ request: api.rpc.bind(api) } as never)
  expect(calls).toContainEqual({ rpc: "task.connector", payload: { taskId: "T-CUT", connector: "bot-chat" } })
})

test("a refresh forgets conversations whose session is gone, but not one opened while it was reading", async () => {
  editChats("cody", () => [{ taskId: "T-GONE" }, { taskId: "T-KEPT", engine: "codex" }])
  const client = {
    request: async (name: string) => {
      if (name !== "task.list") return {}
      editChats("cody", (rows) => [...rows, { taskId: "T-JUST-OPENED" }])
      return { tasks: [{ id: "T-BOT" }, { id: "T-KEPT" }] }
    },
  }
  await refreshBots(client as never)
  expect(botChats(getBot("cody") as never).map((chat) => chat.taskId)).toEqual(["T-KEPT", "T-JUST-OPENED"])
})

test("removing the bot removes its conversations and every routine that delivers to them", async () => {
  editChats("cody", () => [{ taskId: "T-A" }, { taskId: "T-B" }])
  const did: string[] = []
  await removeBot(getBot("cody") as never, {
    routine: async (id) => did.push(id),
    routines: async () => [
      { id: "r-a", target: { taskId: "T-A" } },
      { id: "r-other", target: { taskId: "T-X" } },
    ],
    session: async (id) => did.push(id),
  })
  expect(did).toEqual(["r-wake", "r-a", "T-A", "T-B", "T-BOT"])
  expect(getBot("cody")).toBeNull()
})
