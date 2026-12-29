import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const host = vi.hoisted(() => ({
  sessions: [] as unknown[],
  calls: [] as Array<{ name: string; payload: Record<string, unknown> }>,
  created: true,
  written: true,
}))
vi.mock("@sma1lboy/rove-core/engine/session/hosted-session.ts", async (original) => ({
  ...(await original<object>()),
  ensureHostedSessionHost: async () => ({
    rpc: {
      request: async (name: string, payload: Record<string, unknown> = {}) => {
        host.calls.push({ name, payload })
        if (name === "pty.list") return { sessions: host.sessions, admissionToken: "test" }
        if (name === "pty.open") return { replay: "", alive: true, created: host.created }
        if (name === "pty.write") return { written: host.written }
        return {}
      },
    },
    close() {},
  }),
}))
vi.mock("@sma1lboy/rove-core/engine/session/foreground.ts", async (original) => ({
  ...(await original<object>()),
  psSnapshot: async () => "123 1 /bin/sh\n456 123 claude",
}))
vi.mock("@sma1lboy/rove-core/engine/core/trust-worktree.ts", () => ({ trustEngineWorktree() {} }))

import { defaultApiRuntime } from "@sma1lboy/rove-api/cli/api/runtime/runtime.ts"
import { tabsDaemon } from "./tabs-daemon-fake.ts"

let home: string
const statePath = (): string => join(home, ".config/rove/state.json")
const target = (extra = {}) => ({
  id: "t",
  kind: "task" as const,
  worktreePath: home,
  repo: home,
  vendor: "claude" as const,
  ...extra,
})
const oneEngineTab = () => ({
  tabs: [{ kind: "engine", id: "tab-1", title: null, ordinal: 1 }],
  activeId: "tab-1",
  nextOrdinal: 2,
})

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-api-tab-new-"))
  vi.stubEnv("ROVE_HOME_DIR", home)
  vi.stubEnv("SHELL", "/bin/sh")
  host.sessions = []
  host.calls = []
  host.created = true
  host.written = true
  mkdirSync(join(home, ".config/rove"), { recursive: true })
})
afterEach(() => vi.unstubAllEnvs())

function seed(state: Record<string, unknown>): void {
  writeFileSync(statePath(), JSON.stringify(state))
}

it("a shell tab is a command row with the login shell and no title, opened through the daemon", async () => {
  seed({})
  const daemon = tabsDaemon({ seed: { t: oneEngineTab() } })

  const first = await defaultApiRuntime.openTab(daemon.client, target(), "shell")
  const second = await defaultApiRuntime.openTab(daemon.client, target(), "shell")

  expect([first.tab.id, second.tab.id]).toEqual(["tab-2", "tab-3"])
  expect(first.session).toBe("t::tab-2")
  const saved = daemon.tabs("t")
  expect(saved?.tabs.map((t) => t.id)).toEqual(["tab-1", "tab-2", "tab-3"])
  expect(saved?.tabs[1]).toEqual({ kind: "command", id: "tab-2", title: null, ordinal: 2, command: ["/bin/sh"] })
  expect(saved?.nextOrdinal).toBe(4)
  expect(daemon.applied.flatMap((a) => a.ops.filter((op) => op.op === "open"))).toHaveLength(2)
  expect(JSON.parse(readFileSync(statePath(), "utf8"))).toEqual({})
  const typed = host.calls.filter((c) => c.name === "pty.write").map((c) => c.payload.key)
  expect(typed).toEqual(["t::tab-2", "t::tab-3"])
})

it("a shell's --type text is typed once, after the identity export, with Enter", async () => {
  seed({})
  const daemon = tabsDaemon({ seed: { t: oneEngineTab() } })

  await defaultApiRuntime.openTab(daemon.client, target(), "shell", { type: "npm run dev" })

  const writes = host.calls.filter((c) => c.name === "pty.write").map((c) => c.payload.data)
  expect(writes).toHaveLength(2)
  expect(String(writes[0])).toContain("ROVE_TASK_ID=t")
  expect(writes[1]).toBe("npm run dev\r")
})

it("a shell that ended before the --type text went in is a failure, not a tab that ran it", async () => {
  seed({})
  host.written = false
  const daemon = tabsDaemon({ seed: { t: oneEngineTab() } })
  await expect(
    defaultApiRuntime.openTab(daemon.client, target(), "shell", { type: "npm run dev" }),
  ).rejects.toMatchObject({ code: "SESSION_FAILED" })
})

it("an omp tab is told to draw pictures, whoever opens it", async () => {
  seed({})
  await defaultApiRuntime.openTab(tabsDaemon({ seed: {} }).client, target({ vendor: "omp" }), "engine")

  const command = host.calls.find((c) => c.name === "pty.open")?.payload.command as string[]
  expect(command[2]).toContain("PI_KITTY_PLACEHOLDERS='1'")
})

it("a home shell on a fresh task is its tab-1, never an engine tab-1 with a shell behind it", async () => {
  seed({})
  const daemon = tabsDaemon({ seed: {} })

  const opened = await defaultApiRuntime.openTab(daemon.client, target(), "shell", { home: true })

  expect(opened.session).toBe("t::tab-1")
  expect(daemon.tabs("t")?.tabs).toEqual([
    { kind: "command", id: "tab-1", title: null, ordinal: 1, command: ["/bin/sh"] },
  ])
  await expect(
    defaultApiRuntime.openTab(tabsDaemon({ seed: { t: oneEngineTab() } }).client, target(), "shell", { home: true }),
  ).rejects.toMatchObject({ code: "SESSION_FAILED" })
})

it("two concurrent tab-news get two distinct ids from the daemon", async () => {
  seed({})
  const daemon = tabsDaemon({ seed: { t: oneEngineTab() } })

  const [a, b] = await Promise.all([
    defaultApiRuntime.openTab(daemon.client, target(), "shell"),
    defaultApiRuntime.openTab(daemon.client, target(), "shell"),
  ])

  expect(a.tab.id).not.toBe(b.tab.id)
  expect(new Set([a.session, b.session]).size).toBe(2)
  expect(
    daemon
      .tabs("t")
      ?.tabs.map((t) => t.id)
      .sort(),
  ).toEqual(["tab-1", a.tab.id, b.tab.id].sort())
})

it("an engine starts the task's own tab-1, not a second tab beside an empty one", async () => {
  seed({})
  const daemon = tabsDaemon()

  const opened = await defaultApiRuntime.openTab(daemon.client, target(), "engine")

  expect(opened.session).toBe("t::tab-1")
  expect(opened.tab).toMatchObject({ kind: "engine", id: "tab-1", spawned: true })
  expect(daemon.tabs("t")?.tabs).toEqual([opened.tab])
})

it("attaching to a session that already existed is a refusal, not a new tab", async () => {
  seed({})
  host.created = false
  const daemon = tabsDaemon()

  await expect(defaultApiRuntime.openTab(daemon.client, target(), "shell")).rejects.toMatchObject({
    code: "TAB_COLLISION",
  })

  expect(host.calls.some((c) => c.name === "pty.write")).toBe(false)
})

it("an engine refused by engine.maxLiveSessions starts nothing", async () => {
  seed({ "engine.maxLiveSessions": 1 })
  const daemon = tabsDaemon()
  host.sessions = [{ key: "other::tab-1", pid: 123, alive: true, command: ["claude"], title: "" }]

  await expect(defaultApiRuntime.openTab(daemon.client, target(), "engine")).rejects.toMatchObject({
    code: "ENGINE_LIMIT",
  })

  expect(host.calls.some((c) => c.name === "pty.openChecked")).toBe(false)
})
