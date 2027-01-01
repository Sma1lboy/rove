import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const host = vi.hoisted(() => ({
  alive: true,
  opens: "T-1",
  error: "",
  commands: false as boolean | "unknown",
  launches: [] as string[],
  marked: [] as boolean[],
  onOpen: () => {},
  pid: 0,
  close: vi.fn(),
}))
vi.mock("@sma1lboy/rove-core/engine/headless/build.ts", () => ({ thisBuild: async () => "new" }))
vi.mock("@sma1lboy/rove-core/engine/session/hosted-session.ts", async (original) => {
  const rpc = {
    request: async (name: string, payload: Record<string, unknown> = {}) => {
      if (name === "pty.list")
        return { sessions: [{ key: "t1::tab-1", alive: host.alive, pid: 7, command: ["rove"] }], admissionToken: "x" }
      if (name === "pty.kill") {
        host.close(payload)
        host.alive = false
      }
      if (name.startsWith("pty.open")) {
        host.launches.push(String((payload.command as string[])[2]))
        host.alive = true
        host.onOpen()
        return { replay: "", alive: true, created: true }
      }
      if (name === "pty.peek") return { alive: true, data: "" }
      return {}
    },
  }
  return { ...(await original<object>()), ensureHostedSessionHost: async () => ({ rpc, close() {} }) }
})
vi.mock("@sma1lboy/rove-core/engine/session/session-engine-presence.ts", async (original) => ({
  ...(await original<object>()),
  enginePresence: async () => ({ kind: "engine", vendor: "codex" }),
}))
vi.mock("@sma1lboy/rove-core/engine/session/background-running.ts", () => ({
  commandsRunning: async () => host.commands,
}))
vi.mock("@sma1lboy/rove-core/engine/session/process-tree.ts", () => ({ treeOf: async () => [7, host.pid] }))
vi.mock("@sma1lboy/rove-core/engine/core/trust-worktree.ts", () => ({ trustEngineWorktree() {} }))
vi.mock("@sma1lboy/rove-core/engine/session/hosted-screen-readiness.ts", async (original) => ({
  ...(await original<object>()),
  awaitEngineInput: async () => true,
}))

import { restartBot } from "@sma1lboy/rove-api/cli/api/runtime/bot-restart.ts"
import { defaultApiRuntime } from "@sma1lboy/rove-api/cli/api/runtime/runtime.ts"
import { botCommand } from "@sma1lboy/rove-core/bots/session.ts"
import { botHome, createBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import { handOver } from "@sma1lboy/rove-core/engine/headless/hand-over.ts"
import { headlessControlPath, headlessLivePath } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { readPtyExitRecords } from "@sma1lboy/rove-daemon/daemon/pty/pty-exit-store.ts"
import { taskFixture } from "./api-handler-fixtures.ts"
import { type TabsDaemon, tabsDaemon } from "./tabs-daemon-fake.ts"

let home: string
let daemon: TabsDaemon
let child: ChildProcessWithoutNullStreams
const controls = () =>
  readFileSync(headlessControlPath("t1", "tab-1"), "utf8")
    .trim()
    .split("\n")
    .map((s) => JSON.parse(s))
const path = () => headlessLivePath("t1", "tab-1")
const live = (state: object) => {
  mkdirSync(dirname(path()), { recursive: true })
  writeFileSync(path(), JSON.stringify({ pid: process.pid, engine: "codex", working: false, movedAt: 1000, ...state }))
}
const row = async () => {
  const { state } = (await daemon.client.request("tabs.get", { taskId: "t1" })) as {
    state: { tabs: Record<string, unknown>[] }
  }
  return state.tabs[0]
}
const restart = () =>
  restartBot(daemon.client, defaultApiRuntime, { ...updateBot("ben", {}), taskId: "t1" } as Parameters<
    typeof restartBot
  >[2])

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-bot-restart-"))
  vi.stubEnv("ROVE_HOME_DIR", home)
  vi.stubEnv("SHELL", "/bin/sh")
  createBot({ name: "Ben", id: "ben", engine: "codex" })
  updateBot("ben", { taskId: "t1", wake: "A1" })
  const task = {
    ...taskFixture({ id: "t1" }),
    kind: "dir",
    title: "Ben",
    vendor: "codex",
    connector: "bot",
    command: botCommand("codex"),
    worktreePath: botHome("ben"),
    repo: botHome("ben"),
  }
  daemon = tabsDaemon({
    seed: {
      t1: {
        tabs: [{ kind: "engine", id: "tab-1", title: null, ordinal: 1, sessionId: "T-1", spawned: true }],
        activeId: "tab-1",
        nextOrdinal: 2,
      },
    },
    extra: { "task.get": () => ({ task }), "task.list": () => ({ tasks: [task] }) },
  })
  child = spawn(process.execPath, ["-e", "process.stdin.resume()"])
  host.close.mockReset()
  Object.assign(host, { alive: true, commands: false, launches: [], pid: child.pid })
  host.onOpen = () => {
    writeFileSync(headlessControlPath("t1", "tab-1"), "")
    live({ sessionId: "T-1", build: "new", took: [] })
  }
  live({ pid: child.pid, sessionId: "T-1", build: "old" })
})
afterEach(() => {
  child.stdin.end()
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

it("reopens the same conversation, sends nothing, and keeps the time the chat last moved", async () => {
  expect(await restart()).toBe("restarted")
  expect(host.launches).toHaveLength(1)
  expect(host.launches[0]).toMatch(/_headless codex resume .* T-1;/)
  expect(readFileSync(headlessControlPath("t1", "tab-1"), "utf8")).toBe('{"op":"moved","at":1000}\n')
  expect(await row()).toMatchObject({ sessionId: "T-1", spawned: true })
  expect((await row())?.reopening).toBeUndefined()
  expect(host.close).toHaveBeenCalledWith(expect.objectContaining({ reason: "rove-update", wait: true }))
  expect(readPtyExitRecords()["t1::tab-1#closed"]?.reason).toBe("rove-update")
  expect(await restart()).toBe("current")
  expect(host.launches).toHaveLength(1)
})

it("keeps why the last turn failed", async () => {
  live({ pid: child.pid, sessionId: "T-1", build: "old", error: "Individual quota reached." })
  expect(await restart()).toBe("restarted")
  expect(controls()).toEqual([{ op: "moved", at: 1000, error: "Individual quota reached." }])
})

it("leaves a bot alone that got a message just now or still runs a command", async () => {
  host.commands = true
  expect(await restart()).toBe("holding")
  host.commands = false
  live({ pid: child.pid, sessionId: "T-1", canRenew: true })
  const updating = restart()
  await vi.waitFor(() => expect(controls()[0].op).toBe("renew"))
  live({ pid: child.pid, sessionId: "T-1", working: true })
  expect(await updating).toBe("busy")
  live({ pid: child.pid, sessionId: "T-1", draft: true })
  expect(await restart()).toBe("busy")
  expect(host.launches).toEqual([])
  expect(host.alive).toBe(true)
  expect((await row())?.reopening).toBeUndefined()
})

it("waits for the old host to finish and delivers a racing follow-up only to the replacement, once", async () => {
  live({ pid: child.pid, sessionId: "T-1", canRenew: true, took: [] })
  const updating = restart()
  await vi.waitFor(() => expect(controls()[0]).toMatchObject({ op: "renew", pid: child.pid }))
  expect((await row())?.updating).toBe(true)
  const message = { op: "follow-up" as const, id: "once", text: "while updating" }
  const sent = handOver("t1", "tab-1", message)
  expect(host.close).not.toHaveBeenCalled()
  child.stdin.end()
  await expect(updating).resolves.toBe("restarted")
  await vi.waitFor(() => expect(controls().at(-1)).toEqual(message))
  live({ sessionId: "T-1", build: "new", took: [{ id: "once" }] })
  await expect(sent).resolves.toBe("taken")
  await expect(handOver("t1", "tab-1", message)).resolves.toBe("taken")
  expect(controls().filter((c) => c.op === message.op)).toEqual([message])
  expect((await row())?.updating).toBeUndefined()
})

it("says so when the conversation could not be reopened, and keeps its id", async () => {
  host.onOpen = () => live({ pid: 2 ** 30, error: "could not reopen conversation T-1" })
  await expect(restart()).rejects.toThrow("could not reopen conversation T-1")
  expect(await row()).toMatchObject({ sessionId: "T-1", spawned: true })
})
