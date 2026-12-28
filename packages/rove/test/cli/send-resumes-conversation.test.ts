import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

interface Session {
  key: string
  pid: number | null
  alive: boolean
  restored?: boolean
  evicted?: boolean
  command: string[]
}
const host = vi.hoisted(() => ({
  sessions: [] as Session[],
  opened: [] as string[],
  typed: [] as string[],
  killed: [] as string[],
  resumeFails: null as { cause: string; engine: string } | null,
}))
const failedResume = () => host.resumeFails !== null && host.opened.at(-1)?.includes("--resume")
vi.mock("@sma1lboy/rove-core/engine/session/hosted-session.ts", async (original) => ({
  ...(await original<object>()),
  ensureHostedSessionHost: async () => ({
    rpc: {
      request: async (name: string, payload: Record<string, unknown> = {}) => {
        if (name === "pty.list") return { sessions: [...host.sessions], admissionToken: "test" }
        if (name === "pty.kill") {
          host.killed.push(payload.key as string)
          host.sessions = host.sessions.filter((session) => session.key !== payload.key)
        }
        if (name === "pty.open" || name === "pty.openChecked") {
          const command = payload.command as string[]
          host.opened.push(command.join(" "))
          host.sessions = [{ key: payload.key as string, pid: 42, alive: true, command }]
          return { replay: "", alive: true, created: true }
        }
        return {}
      },
    },
    close() {},
  }),
  awaitEngineProcess: async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
    return failedResume() ? null : { pid: 43, vendor: "claude" }
  },
  hostedStartFailure: async () => (failedResume() ? { failure: host.resumeFails } : {}),
  deliverToHostedKey: async (_rpc: unknown, _key: string, text: string) => {
    host.typed.push(text)
    return { ready: true, confirmed: true, bytes: text.length }
  },
}))
vi.mock("@sma1lboy/rove-core/engine/session/session-engine-presence.ts", async (original) => ({
  ...(await original<object>()),
  enginePresence: async () => ({ kind: "engine", vendor: "claude" }),
}))
vi.mock("@sma1lboy/rove-core/engine/core/trust-worktree.ts", () => ({ trustEngineWorktree() {} }))

import { defaultApiRuntime } from "@sma1lboy/rove-api/cli/api/runtime/runtime.ts"
import { tabsDaemon } from "./tabs-daemon-fake.ts"

const OLD = "11111111-1111-4111-8111-111111111111"
let home: string

function daemonWith(row: Record<string, unknown> = {}) {
  const tab = { kind: "engine", id: "tab-1", title: null, ordinal: 1, sessionId: OLD, spawned: true, ...row }
  return tabsDaemon({
    seed: { t: { tabs: [tab], activeId: "tab-1", nextOrdinal: 2 } },
    extra: { "task.get": () => ({ task: { id: "t" } }), "task.list": () => ({ tasks: [] }) },
  })
}
const send = (daemon: ReturnType<typeof daemonWith>, extra: object = {}, text = "go on") =>
  defaultApiRuntime.deliverPrompt(
    daemon.client,
    { id: "t", kind: "task", worktreePath: home, repo: home, vendor: "claude", ...extra },
    text,
  )
const savedId = (daemon: ReturnType<typeof daemonWith>) =>
  (daemon.tabs("t")?.tabs[0] as { sessionId?: string } | undefined)?.sessionId

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "rove-send-resume-")))
  vi.stubEnv("ROVE_HOME_DIR", home)
  vi.stubEnv("CLAUDE_CONFIG_DIR", join(home, ".claude"))
  vi.stubEnv("CODEX_HOME", join(home, ".codex"))
  vi.stubEnv("SHELL", "/bin/sh")
  const project = join(home, ".claude/projects", home.replace(/[^a-zA-Z0-9]/g, "-"))
  mkdirSync(project, { recursive: true })
  writeFileSync(join(project, `${OLD}.jsonl`), "{}\n")
  mkdirSync(join(home, ".config/rove"), { recursive: true })
  writeFileSync(join(home, ".config/rove/state.json"), "{}")
  Object.assign(host, { sessions: [], opened: [], typed: [], killed: [], resumeFails: null })
})
afterEach(() => vi.unstubAllEnvs())

it.each([
  ["archived and brought back", []],
  ["frozen by a restart", [{ key: "t::tab-1", pid: null, alive: false, restored: true, command: ["claude"] }]],
])("a send to a session that was %s continues its conversation", async (_name, sessions) => {
  host.sessions = sessions
  const daemon = daemonWith()

  expect(await send(daemon)).toMatchObject({ started: true, resumed: true, delivered: true })

  expect(host.opened).toHaveLength(1)
  expect(host.opened[0]).toContain(`--resume ${OLD}`)
  expect(host.opened[0]).toContain("go on")
  expect(savedId(daemon)).toBe(OLD)
})

it("a send to a session whose first tab was put away goes to that tab, not to another one that is running", async () => {
  host.sessions = [
    { key: "t::tab-1", pid: null, alive: false, restored: true, evicted: true, command: ["claude"] },
    { key: "t::tab-2", pid: 9, alive: true, command: ["claude"] },
  ]
  const daemon = daemonWith()
  writeFileSync(join(home, ".config/rove/state.json"), JSON.stringify({ "terminalTabs.t": daemon.tabs("t") }))

  expect(await send(daemon)).toMatchObject({ session: "t::tab-1", respawned: true, delivered: true })

  expect(host.opened).toHaveLength(1)
  expect(host.opened[0]).toContain(`--resume ${OLD}`)
  expect(host.typed).toEqual(["go on"])
})

it("when the old conversation cannot be reopened, the reply says a new one started and names the old id", async () => {
  host.resumeFails = { cause: "unknown", engine: "Claude Code" }
  const daemon = daemonWith()

  const out = await send(daemon)

  expect(out).toMatchObject({ started: true, delivered: true, newConversation: true, previousSessionId: OLD })
  expect(out.resumed).toBeUndefined()
  expect(host.killed).toEqual(["t::tab-1"])
  expect(host.opened).toHaveLength(2)
  expect(host.opened[1]).toContain(`--session-id ${savedId(daemon)}`)
  expect(savedId(daemon)).not.toBe(OLD)
})

it("an engine that is signed out keeps the old conversation instead of starting over", async () => {
  host.resumeFails = { cause: "signIn", engine: "Claude Code" }
  const daemon = daemonWith()

  await expect(send(daemon)).rejects.toMatchObject({ code: "SESSION_FAILED" })

  expect(host.opened).toHaveLength(1)
  expect(savedId(daemon)).toBe(OLD)
})

it("after the engine was changed, the old engine's conversation is not handed to the new one", async () => {
  const daemon = daemonWith()

  const out = await send(daemon, { vendor: "codex" })

  expect(out).toMatchObject({ newConversation: true, previousSessionId: OLD })
  expect(host.opened).toHaveLength(1)
  expect(host.opened[0]).not.toContain(OLD)
  expect(savedId(daemon)).toBeUndefined()
})

it("two sends at once reopen the conversation once and both arrive", async () => {
  const daemon = daemonWith()

  const both = await Promise.all([send(daemon, {}, "first one"), send(daemon, {}, "second one")])

  expect(host.opened).toHaveLength(1)
  expect(both.filter((out) => out.resumed)).toHaveLength(1)
  expect(both.every((out) => out.delivered)).toBe(true)
  const arrived = [host.opened[0], ...host.typed].join("\n")
  expect(arrived).toContain("first one")
  expect(arrived).toContain("second one")
  expect(host.typed).toHaveLength(1)
})

it.each([{ newTask: true }, { firstConversation: true }])(
  "a new conversation asked for stays new: %o",
  async (asked) => {
    const daemon = daemonWith()

    const out = await send(daemon, asked)

    expect(out.resumed).toBeUndefined()
    expect(host.opened[0]).not.toContain(OLD)
  },
)

it("a session that never ran an engine starts without calling it a new conversation", async () => {
  const out = await send(daemonWith({ sessionId: undefined, spawned: undefined }))

  expect(out).toMatchObject({ started: true, delivered: true })
  expect(out.newConversation).toBeUndefined()
})
