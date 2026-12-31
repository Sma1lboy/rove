import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const host = vi.hoisted(() => ({
  sessions: [] as unknown[],
  calls: [] as Array<{ name: string; payload: Record<string, unknown> }>,
  created: true,
  screen: "",
  screens: [] as string[],
  afterOpen: null as unknown[] | null,
  engine: "none",
}))
vi.mock("@sma1lboy/rove-core/engine/session/session-engine-presence.ts", async (original) => ({
  ...(await original<object>()),
  enginePresence: async () => ({ kind: host.engine, vendor: "claude" }),
}))
vi.mock("@sma1lboy/rove-core/engine/session/hosted-session.ts", async (original) => ({
  ...(await original<object>()),
  ensureHostedSessionHost: async () => ({
    rpc: {
      request: async (name: string, payload: Record<string, unknown> = {}) => {
        host.calls.push({ name, payload })
        if (name === "pty.list") return { sessions: host.sessions, admissionToken: "test" }
        if (name.startsWith("pty.open") && host.afterOpen) host.sessions = host.afterOpen
        if (name === "pty.open") return { replay: "", alive: true, created: host.created, respawned: !host.created }
        if (name === "pty.peek")
          return { alive: true, data: Buffer.from(host.screens.shift() ?? host.screen).toString("base64") }
        return {}
      },
    },
    close() {},
  }),
}))
vi.mock("@sma1lboy/rove-core/engine/core/trust-worktree.ts", () => ({ trustEngineWorktree() {} }))

import { ApiError, invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { runVerb } from "@sma1lboy/rove-api/cli/api/runtime/invoke.ts"
import { defaultApiRuntime } from "@sma1lboy/rove-api/cli/api/runtime/runtime.ts"
import { reviveTab } from "@sma1lboy/rove-api/cli/api/tabs/tab-revive.ts"
import { hookReport } from "@sma1lboy/rove-core/engine/hooks/hook-report.ts"
import { joinTaskTabs } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { DaemonActivityRegistry } from "@sma1lboy/rove-daemon/daemon/activity/activity-registry.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { dispatch, fakeCtx } from "../daemon/handler-test-context.ts"
import { SAID, SAID_AT, linkedWorktree, recordConversation } from "../engine/history-fixtures.ts"
import { INPUT_SCREEN } from "../engine/input-screen.ts"
import { stubUserHome } from "../user-home.ts"
import { FakeClient, recordingDelivery, stubRuntime } from "./api-handler-fixtures.ts"
import { tabsDaemon } from "./tabs-daemon-fake.ts"

let home: string
const target = () => ({ id: "t", kind: "task" as const, worktreePath: home, repo: home, vendor: "claude" as const })
const engineRow = (extra = {}) => ({ kind: "engine", id: "tab-1", title: null, ordinal: 1, ...extra })
const state = (...tabs: unknown[]) => ({ tabs, activeId: "tab-1", nextOrdinal: tabs.length + 1 })
const opened = () => host.calls.find((c) => c.name === "pty.open" || c.name === "pty.openChecked")
const launchLine = (): string => String((opened()?.payload.command as string[])[2])

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-api-tab-revive-"))
  vi.stubEnv("ROVE_HOME_DIR", home)
  vi.stubEnv("SHELL", "/bin/sh")
  host.sessions = []
  host.calls = []
  host.created = true
  host.screen = ""
  host.screens = []
  host.afterOpen = null
  host.engine = "none"
  mkdirSync(join(home, ".config/rove"), { recursive: true })
  writeFileSync(join(home, ".config/rove/state.json"), "{}")
})
afterEach(() => vi.unstubAllEnvs())

it("an answer cannot open a fresh conversation or replace the shell left by the owner", async () => {
  host.sessions = [{ key: "t::tab-1", pid: 123, alive: true, command: ["claude"], title: "" }]
  const resume = (row: object) => {
    const daemon = tabsDaemon({ seed: { t: state(row) }, extra: { "task.get": () => ({ task: target() }) } })
    return defaultApiRuntime.reviveTab(daemon.client, target(), "tab-1", home, {
      requireResume: true,
      replaceExited: true,
    })
  }
  await expect(resume(engineRow())).rejects.toThrow("original conversation")
  host.screen = "Engine ended. This tab is a shell in the same folder now; run the engine again to continue."
  await expect(resume(engineRow({ sessionId: "abc", spawned: true }))).rejects.toThrow("closed")
  expect(opened()).toBeUndefined()
  expect(host.calls.some(({ name }) => name === "pty.kill")).toBe(false)
})

it("a tab with a running PTY is left alone", async () => {
  host.sessions = [{ key: "t::tab-1", pid: 123, alive: true, command: ["claude"], title: "" }]
  const daemon = tabsDaemon({ seed: { t: state(engineRow({ sessionId: "abc", spawned: true })) } })

  const out = await defaultApiRuntime.reviveTab(daemon.client, target(), "tab-1", home)

  expect(out).toEqual({ revived: false, alive: true, resumed: false })
  expect(opened()).toBeUndefined()
})

it("a running tab where Continue was held back must show its input box before the next one", async () => {
  host.sessions = [{ key: "t::tab-1", pid: 123, alive: true, command: ["claude"], title: "" }]
  host.screen = " ❯ 1. Yes, I trust this folder\r\n   2. No, exit\r\n\r\n Enter to confirm · Esc to cancel"
  const daemon = tabsDaemon({ seed: { t: state(engineRow({ sessionId: "abc", spawned: true })) } })
  const revive = (heldBefore: boolean) =>
    defaultApiRuntime.reviveTab(daemon.client, target(), "tab-1", home, { awaitInput: true, heldBefore })

  await expect(revive(true)).rejects.toMatchObject({ code: "AWAITING_PERMISSION" })
  expect(await revive(false)).toMatchObject({ revived: false, alive: true })
  expect(opened()).toBeUndefined()
})

it("a tab whose engine is being reopened is waited for, never opened a second time", async () => {
  const daemon = tabsDaemon({
    seed: { t: state(engineRow({ sessionId: "old", spawned: true, reopening: Date.now() })) },
  })
  const revive = defaultApiRuntime.reviveTab(daemon.client, target(), "tab-1", home, { replaceExited: true })
  await vi.waitFor(() => expect(daemon.requests.length).toBeGreaterThan(1))
  expect(host.calls).toEqual([])

  host.sessions = [{ key: "t::tab-1", pid: 123, alive: true, command: ["claude"], title: "" }]
  await daemon.client.request("tabs.apply", {
    taskId: "t",
    ops: [{ op: "patch", id: "tab-1", set: { sessionId: "new" }, unset: ["reopening"] }],
  })
  expect(await revive).toEqual({ revived: false, alive: true, resumed: false })
  expect(host.calls.map((call) => call.name)).not.toContain("pty.kill")
  expect(opened()).toBeUndefined()
})

it("an engine tab whose key the host lost resumes its persisted conversation, never a prompt", async () => {
  const daemon = tabsDaemon({ seed: { t: state(engineRow({ sessionId: "abc-123", spawned: true })) } })

  const out = await defaultApiRuntime.reviveTab(daemon.client, target(), "tab-1", home)

  expect(out).toEqual({ revived: true, resumed: true, sessionId: "abc-123" })
  expect(opened()?.payload).toMatchObject({ key: "t::tab-1", cwd: home })
  expect(launchLine()).toContain("--resume abc-123")
  expect(daemon.tabs("t")?.tabs[0]).toMatchObject({ sessionId: "abc-123", spawned: true })
})

const MAIN = "aaaaaaaa-1234-4123-bbbb-000000000001"
const CHILD = "bbbbbbbb-1234-7123-bbbb-000000000002"

function ompSession(saved: string) {
  stubUserHome(home)
  vi.stubEnv("PI_CODING_AGENT_DIR", undefined)
  const worktree = join(home, "repo")
  mkdirSync(worktree)
  const dir = join(home, ".omp", "agent", "sessions", "-repo")
  const stem = join(dir, `2026-12-26T10-00-00-000Z_${MAIN}`)
  const parent = `${stem}.jsonl`
  const child = join(stem, "Critique.jsonl")
  const header = (id: string, extra = {}) =>
    `{"type":"title","title":"sample"}\n${JSON.stringify({ type: "session", id, cwd: worktree, ...extra })}\n`
  mkdirSync(stem, { recursive: true })
  writeFileSync(parent, header(MAIN))
  writeFileSync(child, header(CHILD, { forkTrigger: "task", parentSession: parent }))
  writeFileSync(join(dir, "2026-12-26T11-00-00-000Z_newer.jsonl"), header("newer"))
  const daemon = tabsDaemon({ seed: { t: state(engineRow({ sessionId: saved, spawned: true })) } })
  const task = { ...target(), worktreePath: worktree, vendor: "omp" as const }
  const revive = () => defaultApiRuntime.reviveTab(daemon.client, task, "tab-1", worktree, { replaceExited: true })
  return { task, parent, child, header, daemon, revive }
}

it("a running omp turn survives a child's start and finish from an older extension, then resumes after exit", async () => {
  const { task, parent, child, daemon, revive } = ompSession(MAIN)
  const { ctx } = fakeCtx({ getTask: () => task, listTasks: () => [task] })
  const activity = new DaemonActivityRegistry(new DaemonEventBus())
  const report = async (verb: string, session_id: string, transcript_path: string) => {
    const payload = hookReport({
      args: [verb, "--engine", "omp", "--payload", JSON.stringify({ session_id, transcript_path })],
      env: { ROVE_TASK_ID: task.id, ROVE_TAB_ID: "tab-1" },
      cwd: task.worktreePath,
      stdin: "",
    })
    if (payload) await dispatch("engine.reportEvent", payload, { ...ctx, activity, tabs: daemon.store })
  }
  try {
    await report("turn-start", MAIN, parent)
    for (const verb of ["session-start", "turn-start", "turn-complete", "session-end"]) {
      await report(verb, CHILD, child)
      expect.soft(daemon.tabs(task.id)?.tabs[0], verb).toMatchObject({ sessionId: MAIN })
      expect.soft(activity.stateOf(task.id, "tab-1"), verb).toBe("running")
    }
    activity.recordEngineDeath(task.id, "tab-1", { code: 1 }, Date.now())
    host.sessions = [{ key: "t::tab-1", alive: true, command: ["omp"] }]
    host.afterOpen = [{ key: "t::tab-1", alive: true, pid: 123, command: ["omp"] }]
    host.engine = "engine"
    expect(await revive()).toMatchObject({ resumed: true, sessionId: MAIN })
    expect(launchLine()).toContain(`omp -r ${MAIN}`)
    expect(launchLine()).toContain("PI_KITTY_PLACEHOLDERS='1'")
  } finally {
    activity.close()
  }
})

it("repairs a saved omp child id through path aliases even with a newer conversation in the directory", async () => {
  const { task, child, parent, header, daemon, revive } = ompSession(CHILD)
  const alias = join(home, "agent-link")
  symlinkSync(join(home, ".omp", "agent"), alias, "junction")
  vi.stubEnv("PI_CODING_AGENT_DIR", alias)
  const cwd = join(home, "repo-link")
  symlinkSync(task.worktreePath, cwd, "junction")
  writeFileSync(parent, header(MAIN, { cwd }))
  writeFileSync(child, header(CHILD, { forkTrigger: "task", parentSession: realpathSync(parent) }))
  expect(await revive()).toMatchObject({ resumed: true, sessionId: MAIN })
  expect(launchLine()).toContain(`omp -r ${MAIN}`)
  expect(daemon.tabs("t")?.tabs[0]).toMatchObject({ sessionId: MAIN, spawned: true })
})

it("follows nested omp task agents back to the user's fork and stops there", async () => {
  const { child, parent, header, revive } = ompSession("nested")
  writeFileSync(parent, header(MAIN, { parentSession: "/previous.jsonl", forkTrigger: "fork" }))
  const folder = child.slice(0, -".jsonl".length)
  mkdirSync(folder)
  writeFileSync(join(folder, "Nested.jsonl"), header("nested", { parentSession: child }))
  expect(await revive()).toMatchObject({ resumed: true, sessionId: MAIN })
  expect(launchLine()).toContain(`omp -r ${MAIN}`)
})

it("keeps the saved id when two omp conversations both claim the child", async () => {
  const { child, parent, header, revive } = ompSession(CHILD)
  const other = parent.replace(MAIN, "other")
  writeFileSync(other, header("other"))
  mkdirSync(other.slice(0, -".jsonl".length))
  writeFileSync(child.replace(MAIN, "other"), header(CHILD, { forkTrigger: "task", parentSession: other }))
  expect(await revive()).toMatchObject({ sessionId: CHILD })
})

it("does not follow an unrelated parent named by an omp transcript", async () => {
  const { child, header, revive } = ompSession(CHILD)
  writeFileSync(child, header(CHILD, { forkTrigger: "task", parentSession: "/another/project.jsonl" }))
  expect(await revive()).toMatchObject({ sessionId: CHILD })
  expect(launchLine()).toContain(`omp -r ${CHILD}`)
})

it("does not adopt an omp conversation whose recorded folder differs from the tab's", async () => {
  const { parent, header, revive } = ompSession(CHILD)
  writeFileSync(parent, header(MAIN, { cwd: join(home, "another-repo") }))
  expect(await revive()).toMatchObject({ sessionId: CHILD })
})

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
  vi.stubEnv("HOME", home)
  const dir = join(home, ".claude", "projects", "elsewhere")
  mkdirSync(dir, { recursive: true })
  const message = { role: "user", content: SAID }
  writeFileSync(join(dir, "abc-123.jsonl"), `${JSON.stringify({ type: "user", message, timestamp: SAID_AT })}\n`)
}

const RUNNING = [{ key: "t::tab-1", pid: 123, alive: true, command: ["claude"], title: "" }]

it("a conversation the engine never began starts under the same id instead of failing every time", async () => {
  vi.stubEnv("HOME", home)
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

it("a freeze-restored engine tab is respawned in place with the resume launch", async () => {
  host.created = false
  host.sessions = [{ key: "t::tab-1", pid: null, alive: false, restored: true, command: ["claude", "first prompt"] }]
  const daemon = tabsDaemon({ seed: { t: state(engineRow({ sessionId: "abc-123", spawned: true })) } })

  const out = await defaultApiRuntime.reviveTab(daemon.client, target(), "tab-1", home)

  expect(out).toMatchObject({ revived: true, resumed: true })
  expect(launchLine()).toContain("--resume abc-123")
  expect(launchLine()).not.toContain("first prompt")
})

it("an engine tab with no recorded conversation starts fresh and records the id it pinned", async () => {
  const daemon = tabsDaemon({ seed: { t: state(engineRow()) } })

  const out = await defaultApiRuntime.reviveTab(daemon.client, target(), "tab-1", home)

  expect(out.resumed).toBe(false)
  expect(out.sessionId).toMatch(/^[0-9a-f-]{36}$/)
  expect(launchLine()).toContain(`--session-id ${out.sessionId}`)
  expect(launchLine()).not.toContain("--resume")
  expect(daemon.tabs("t")?.tabs[0]).toMatchObject({ sessionId: out.sessionId, spawned: true })
})

it("without $SHELL the relaunch runs in the shell a TUI reattach uses, where a shell-function preset lives", async () => {
  vi.stubEnv("SHELL", "")
  vi.resetModules()
  const { defaultApiRuntime: fresh } = await import("@sma1lboy/rove-api/cli/api/runtime/runtime.ts")
  const { defaultShell } = await import("../../src/tui/panes/terminal/pty-types.ts")
  const daemon = tabsDaemon({ seed: { t: state(engineRow()) } })

  await fresh.reviveTab(daemon.client, target(), "tab-1", home)

  const [shell, flags] = opened()?.payload.command as string[]
  expect(shell).toBe(defaultShell())
  expect(flags).toBe("-ilc")
})

it("a shell tab reopens its login shell and exports its ids again", async () => {
  const shell = { kind: "command", id: "tab-2", title: null, ordinal: 2, command: ["/bin/sh"] }
  const daemon = tabsDaemon({ seed: { t: state(engineRow(), shell) } })

  const out = await defaultApiRuntime.reviveTab(daemon.client, target(), "tab-2", home)

  expect(out).toEqual({ revived: true, resumed: false })
  expect(opened()?.payload).toMatchObject({ key: "t::tab-2", cwd: home, command: ["/bin/sh"] })
  expect(host.calls.find((c) => c.name === "pty.write")?.payload.data).toContain("ROVE_TAB_ID=tab-2")
})

it("a dead non-restored engine corpse is cleared, then reopened", async () => {
  host.sessions = [{ key: "t::tab-1", pid: null, alive: false, command: ["claude"] }]
  const daemon = tabsDaemon({ seed: { t: state(engineRow({ sessionId: "abc-123", spawned: true })) } })

  const out = await defaultApiRuntime.reviveTab(daemon.client, target(), "tab-1", home)

  expect(out).toMatchObject({ revived: true, resumed: true })
  const names = host.calls.map((c) => c.name)
  expect(host.calls.find((c) => c.name === "pty.kill")?.payload).toMatchObject({ key: "t::tab-1" })
  expect(names.indexOf("pty.kill")).toBeLessThan(names.findIndex((n) => n === "pty.open" || n === "pty.openChecked"))
})

it("a dead non-restored shell corpse is cleared, then reopened", async () => {
  const shell = { kind: "command", id: "tab-2", title: null, ordinal: 2, command: ["/bin/sh"] }
  host.sessions = [{ key: "t::tab-2", pid: null, alive: false, command: ["/bin/sh"] }]
  const daemon = tabsDaemon({ seed: { t: state(engineRow(), shell) } })

  const out = await defaultApiRuntime.reviveTab(daemon.client, target(), "tab-2", home)

  expect(out).toEqual({ revived: true, resumed: false })
  expect(host.calls.some((c) => c.name === "pty.kill")).toBe(true)
  expect(opened()?.payload).toMatchObject({ key: "t::tab-2" })
})

it("with replaceExited a running session whose engine is gone is closed, then relaunched", async () => {
  host.sessions = [{ key: "t::tab-1", pid: 123, alive: true, command: ["/bin/zsh", "-ilc", "claude"], title: "" }]
  const daemon = tabsDaemon({ seed: { t: state(engineRow({ sessionId: "abc-123", spawned: true })) } })

  const out = await defaultApiRuntime.reviveTab(daemon.client, target(), "tab-1", home, { replaceExited: true })

  expect(out).toMatchObject({ revived: true, resumed: true })
  const names = host.calls.map((c) => c.name)
  expect(host.calls.find((c) => c.name === "pty.kill")?.payload).toMatchObject({ key: "t::tab-1", wait: true })
  expect(names.indexOf("pty.kill")).toBeLessThan(names.findIndex((n) => n === "pty.open" || n === "pty.openChecked"))
  expect(launchLine()).toContain("--resume abc-123")
})

it("a session whose first start failed before its tab was recorded relaunches as the task's own tab-1", async () => {
  host.sessions = [{ key: "t::tab-1", pid: 123, alive: true, command: ["/bin/zsh", "-ilc", "claude"], title: "" }]
  const daemon = tabsDaemon({ seed: {} })

  const out = await defaultApiRuntime.reviveTab(daemon.client, target(), "tab-1", home, { replaceExited: true })

  expect(out).toMatchObject({ revived: true, resumed: false })
  expect(daemon.tabs("t")?.tabs[0]).toMatchObject({ id: "tab-1", kind: "engine" })
  expect(opened()?.payload).toMatchObject({ key: "t::tab-1" })
})

function replaceFailedStart() {
  const task = { ...target(), vendor: "codex", command: "codex" }
  const daemon = tabsDaemon({ extra: { "task.get": () => ({ task }) } })
  const key = "t::tab-1"
  const sessions = [{ key, pid: 123, alive: true, command: ["codex"] }]
  host.sessions = sessions
  const tabs = joinTaskTabs(undefined, task.id, sessions, {}, undefined, new Map([[key, false]]))
  const { deliver, calls } = recordingDelivery()
  const result = invokeVerb(
    "send",
    [
      ...["--task-id", task.id, "--tab", "tab-1", "--replace", "--command", "claude", "--model", "haiku"],
      ...["--reviewed-handoff", "--plain", "--prompt", "first message"],
    ],
    {
      client: daemon.client,
      runtime: stubRuntime({ taskTabs: async () => ({ tabs, running: false }), reviveTab, deliverPrompt: deliver }),
    },
  )
  return { result, calls, daemon }
}

it("send --replace starts the picked engine when the first engine exited before saving tab-1", async () => {
  host.afterOpen = RUNNING
  host.engine = "engine"
  host.screen = INPUT_SCREEN
  const { result, calls, daemon } = replaceFailedStart()
  await expect(result).resolves.toMatchObject({ delivered: true, replacedTab: "tab-1" })
  expect(launchLine()).toContain("claude")
  expect(launchLine()).toContain("--model haiku")
  expect(calls.map((c) => c.prompt)).toEqual(["first message"])
  expect(daemon.tabs("t")?.tabs[0]).toMatchObject({ vendor: "claude", model: "haiku", spawned: true })
})

it("a failed replacement reports the new engine's error and restores the task defaults", async () => {
  host.afterOpen = []
  host.screen = "Not logged in · Please run /login\r\n  ⚠ Engine exited (code 1).\r\n"
  const { result, calls, daemon } = replaceFailedStart()
  await expect(result).rejects.toMatchObject({
    code: "SESSION_FAILED",
    data: { failure: { engine: "Claude", cause: "signIn" } },
  })
  expect(calls).toHaveLength(0)
  expect(daemon.tabs("t")?.tabs).toEqual([engineRow()])
})

it("a task that never had a tab (a bot made with --no-hello) gets its tab-1 and a fresh engine", async () => {
  const daemon = tabsDaemon({ seed: {} })

  const out = await defaultApiRuntime.reviveTab(daemon.client, target(), "tab-1", home, { replaceExited: true })

  expect(out).toMatchObject({ revived: true, resumed: false })
  expect(daemon.tabs("t")?.tabs[0]).toMatchObject({ id: "tab-1", kind: "engine" })
  expect(opened()?.payload).toMatchObject({ key: "t::tab-1" })
})

it("a freeze-restored corpse is respawned in place, never killed", async () => {
  host.created = false
  host.sessions = [{ key: "t::tab-1", pid: null, alive: false, restored: true, command: ["claude"] }]
  const daemon = tabsDaemon({ seed: { t: state(engineRow()) } })

  await defaultApiRuntime.reviveTab(daemon.client, target(), "tab-1", home)

  expect(host.calls.some((c) => c.name === "pty.kill")).toBe(false)
})

it("a tab the task does not hold is TAB_NOT_FOUND and opens nothing", async () => {
  const daemon = tabsDaemon({ seed: { t: state(engineRow()) } })

  await expect(defaultApiRuntime.reviveTab(daemon.client, target(), "tab-9", home)).rejects.toMatchObject({
    code: "TAB_NOT_FOUND",
  })

  expect(opened()).toBeUndefined()
})

it("a split leaf is refused with the verb that reopens it", async () => {
  const run = invokeVerb("tab-revive", ["--task-id", "t", "--tab", "tab-1::leaf-2"], {
    client: new FakeClient(),
    runtime: stubRuntime(),
  })

  await expect(run).rejects.toBeInstanceOf(ApiError)
  await expect(run).rejects.toMatchObject({
    code: "BAD_FLAG",
    data: { nextCommandArgs: expect.arrayContaining(["tab-split", "reset", "leaf-2"]) },
  })
})

const OLD = "aaaaaaaa-1111-2222-3333-444444444444"
const reviveLinked = (
  vendor: "codex" | "kimi",
  link: string,
  others: readonly { id: string; worktreePath: string }[],
) => {
  const daemon = tabsDaemon({
    seed: { t: state(engineRow({ vendor })) },
    extra: {
      "task.get": () => ({ task: { id: "t", prompt: SAID, createdAt: SAID_AT } }),
      "task.list": () => ({ tasks: [{ id: "t", worktreePath: link }, ...others] }),
    },
  })
  return defaultApiRuntime.reviveTab(daemon.client, { ...target(), vendor, worktreePath: link }, "tab-1", link)
}

it.each(["codex", "kimi"] as const)(
  "a %s session whose workspace is a symlink resumes the conversation the engine saved under the real folder",
  async (vendor) => {
    const { home: engineHome, real, link } = linkedWorktree()
    recordConversation[vendor](engineHome, real, OLD)

    expect(await reviveLinked(vendor, link, [])).toEqual({ revived: true, resumed: true, sessionId: OLD })
    expect(launchLine()).toContain(OLD)
  },
)

it("two sessions in one folder under different spellings do not take each other's conversation", async () => {
  const { home: engineHome, real, link } = linkedWorktree()
  recordConversation.kimi(engineHome, real, OLD)

  expect(await reviveLinked("kimi", link, [{ id: "other", worktreePath: real }])).toMatchObject({ resumed: false })
  expect(launchLine()).not.toContain(OLD)
})
