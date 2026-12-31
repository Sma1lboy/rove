import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("@sma1lboy/rove-core/engine/session/session-engine-presence.ts", async (original) => ({
  ...(await original<object>()),
  ...(await import("./tab-revive-host.ts")).presence,
}))
vi.mock("@sma1lboy/rove-core/engine/session/hosted-session.ts", async (original) => ({
  ...(await original<object>()),
  ...(await import("./tab-revive-host.ts")).sessionHost,
}))
vi.mock("@sma1lboy/rove-core/engine/core/trust-worktree.ts", () => ({ trustEngineWorktree() {} }))

import { runVerb } from "@sma1lboy/rove-api/cli/api/runtime/invoke.ts"
import { defaultApiRuntime } from "@sma1lboy/rove-api/cli/api/runtime/runtime.ts"
import { SAID, SAID_AT } from "../engine/history-fixtures.ts"
import { INPUT_SCREEN } from "../engine/input-screen.ts"
import { RUNNING, host, resetHost } from "./tab-revive-host.ts"
import { tabsDaemon } from "./tabs-daemon-fake.ts"

let home: string
const target = () => ({ id: "t", kind: "task" as const, worktreePath: home, repo: home, vendor: "claude" as const })
const engineRow = (extra = {}) => ({ kind: "engine", id: "tab-1", title: null, ordinal: 1, ...extra })
const state = (...tabs: unknown[]) => ({ tabs, activeId: "tab-1", nextOrdinal: tabs.length + 1 })

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-api-tab-gives-up-"))
  vi.stubEnv("ROVE_HOME_DIR", home)
  vi.stubEnv("HOME", home)
  vi.stubEnv("SHELL", "/bin/sh")
  resetHost()
  mkdirSync(join(home, ".config/rove"), { recursive: true })
  writeFileSync(join(home, ".config/rove/state.json"), "{}")
})
afterEach(() => vi.unstubAllEnvs())

const NO_CONVERSATION =
  "No conversation found with session ID: abc-123\r\n\r\n  ⚠ Engine exited (code 1). Check Settings → Engines and fix the launch command.\r\n"
const cli = { cli: true } as const
const web = { cli: false, daemon: true } as const
const reviveVerb = (caller: typeof cli | typeof web) => {
  const daemon = tabsDaemon({
    seed: { t: state(engineRow({ sessionId: "abc-123", spawned: true })) },
    extra: { "task.get": () => ({ task: target() }), "task.list": () => ({ tasks: [target()] }) },
  })
  const argv = ["--task-id", "t", "--tab", "tab-1"]
  return runVerb("tab-revive", { argv }, { client: daemon.client, runtime: defaultApiRuntime, caller })
}

function recordClaude() {
  const dir = join(home, ".claude", "projects", "elsewhere")
  mkdirSync(dir, { recursive: true })
  const message = { role: "user", content: SAID }
  writeFileSync(join(dir, "abc-123.jsonl"), `${JSON.stringify({ type: "user", message, timestamp: SAID_AT })}\n`)
}

it("a conversation the engine never began starts under the same id instead of failing every time", async () => {
  host.engine = "engine"
  host.afterOpen = RUNNING
  host.screens = [NO_CONVERSATION]
  host.screen = INPUT_SCREEN
  expect(await reviveVerb(cli)).toMatchObject({ revived: true, resumed: false, sessionId: "abc-123" })
  const launches = host.calls
    .filter(({ name }) => name === "pty.open")
    .map(({ payload }) => String((payload.command as string[])[2]))
  expect(launches).toEqual([
    expect.stringContaining("--resume abc-123"),
    expect.stringContaining("--session-id abc-123"),
  ])
})

it("an engine that gives up after it reopened is an error that says why, not resumed", async () => {
  recordClaude()
  host.screen = NO_CONVERSATION
  await expect(reviveVerb(cli)).rejects.toMatchObject({
    code: "SESSION_FAILED",
    message: expect.stringContaining("No conversation found"),
  })
})

it("an engine that is up for a moment and then gives up is an error too", async () => {
  recordClaude()
  host.engine = "engine"
  host.afterOpen = RUNNING
  host.screens = ["Loading", "Loading"]
  host.screen = NO_CONVERSATION
  await expect(reviveVerb(cli)).rejects.toMatchObject({ code: "SESSION_FAILED" })
})

it("a terminal that closes without a word is an error, and one showing its input box is resumed", async () => {
  await expect(reviveVerb(cli)).rejects.toMatchObject({ code: "SESSION_FAILED" })

  host.engine = "engine"
  host.afterOpen = RUNNING
  host.screen = INPUT_SCREEN
  expect(await reviveVerb(cli)).toMatchObject({ revived: true, resumed: true })
})

it("the web opens the terminal at once and shows what the engine printed", async () => {
  host.screen = NO_CONVERSATION
  expect(await reviveVerb(web)).toMatchObject({ revived: true, resumed: true })
  expect(host.calls.map((call) => call.name)).not.toContain("pty.peek")
})
