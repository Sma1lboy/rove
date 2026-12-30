import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { EngineTab } from "@sma1lboy/rove-core/tabs/terminal-tab-shapes.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const host = vi.hoisted(() => ({
  alive: true,
  screen: "",
  launches: [] as string[],
  exits: null as RegExp | null,
  commands: false as boolean | "unknown",
}))
vi.mock("@sma1lboy/rove-core/engine/session/hosted-session.ts", async (original) => {
  const rpc = {
    request: async (name: string, payload: Record<string, unknown> = {}) => {
      if (name === "pty.list")
        return { sessions: [{ key: "t1::tab-1", alive: host.alive, pid: 7, command: ["claude"] }], admissionToken: "x" }
      if (name === "pty.kill") host.alive = false
      if (name === "pty.open") {
        const line = String((payload.command as string[])[2])
        host.launches.push(line)
        host.alive = !host.exits?.test(line)
        return { replay: "", alive: true, created: true }
      }
      if (name === "pty.peek") return { alive: host.alive, data: Buffer.from(host.screen).toString("base64") }
      return {}
    },
  }
  return { ...(await original<object>()), ensureHostedSessionHost: async () => ({ rpc, close() {} }) }
})
vi.mock("@sma1lboy/rove-core/engine/session/session-engine-presence.ts", async (original) => ({
  ...(await original<object>()),
  enginePresence: async () => ({ kind: "engine", vendor: "claude" }),
}))
vi.mock("@sma1lboy/rove-core/engine/session/background-running.ts", () => ({
  commandsRunning: async () => host.commands,
}))
vi.mock("@sma1lboy/rove-core/engine/session/process-tree.ts", () => ({ treeOf: async () => [7], signal() {} }))
vi.mock("@sma1lboy/rove-core/engine/core/trust-worktree.ts", () => ({ trustEngineWorktree() {} }))

import { type ApiError, invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { defaultApiRuntime } from "@sma1lboy/rove-api/cli/api/runtime/runtime.ts"
import { INPUT_SCREEN } from "../engine/input-screen.ts"
import { stubRuntime, taskFixture } from "./api-handler-fixtures.ts"
import { type TabsDaemon, tabsDaemon } from "./tabs-daemon-fake.ts"

const SID = "11111111-1111-4111-8111-111111111111"

let home: string
let transcript: string
let daemon: TabsDaemon
let task: Record<string, unknown>
let activity: string
let queued: Record<string, unknown>[]

const seed = (row: object = {}) => {
  daemon = tabsDaemon({
    seed: {
      t1: {
        tabs: [{ kind: "engine", id: "tab-1", title: null, ordinal: 1, sessionId: SID, spawned: true, ...row }],
        activeId: "tab-1",
        nextOrdinal: 2,
      },
    },
    extra: {
      "task.get": () => ({ task }),
      "task.list": () => ({ tasks: [task] }),
      "task.setVendor": ({ vendor, model, effort }) => {
        task = {
          ...task,
          vendor,
          ...(model === undefined ? {} : { model }),
          ...(effort === undefined ? {} : { modelEffort: effort }),
        }
        return {}
      },
      "debug.inspect": () => ({ activity: { tabs: { t1: { "tab-1": { state: activity, at: 0 } } } } }),
      "engine.reportEvent": () => ({}),
      "queue.add": (item) => {
        if (activity !== "running" && !item.held) return { queued: false }
        queued.push(item)
        return { queued: true, item: { id: "q-1" }, position: 1 }
      },
    },
  })
}
const row = () => daemon.tabs("t1")?.tabs[0] as EngineTab
const runtime = () =>
  stubRuntime({
    reviveTab: defaultApiRuntime.reviveTab,
    taskTabs: async () => ({
      tabs: [{ id: "tab-1", alive: host.alive, engineAlive: host.alive }] as never,
      running: true,
    }),
  })
const run = (...args: string[]) =>
  invokeVerb("tab-engine", ["--task-id", "t1", "--tab", "tab-1", ...args], {
    client: daemon.client,
    runtime: runtime(),
  }) as Promise<Record<string, unknown>>
const failure = (work: Promise<unknown>) =>
  work.then(
    () => expect.unreachable("should have failed"),
    (err: ApiError) => err,
  )

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-api-tab-engine-"))
  for (const key of ["HOME", "USERPROFILE", "ROVE_HOME_DIR"]) vi.stubEnv(key, home)
  vi.stubEnv("CLAUDE_CONFIG_DIR", "")
  vi.stubEnv("SHELL", "/bin/sh")
  const folder = join(home, ".claude", "projects", "-wt-t1")
  mkdirSync(folder, { recursive: true })
  transcript = join(folder, `${SID}.jsonl`)
  writeFileSync(transcript, "{}\n")
  Object.assign(host, { alive: true, screen: INPUT_SCREEN, launches: [], exits: null, commands: false })
  task = taskFixture()
  activity = "idle"
  queued = []
  seed()
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

it("reopens the same conversation on the picked model and effort", async () => {
  expect(await run("--model", "opus", "--effort", "high")).toMatchObject({ applied: "now", restarted: true })

  expect(host.launches).toHaveLength(1)
  expect(host.launches[0]).toContain(`--resume ${SID}`)
  expect(host.launches[0]).not.toContain("--session-id")
  expect(host.launches[0]).toMatch(/--model opus\b/)
  expect(host.launches[0]).toMatch(/--effort high\b/)
  expect(row()).toMatchObject({ sessionId: SID, spawned: true })
  expect(row().reopening).toBeUndefined()
  expect(task).toMatchObject({ model: "opus", modelEffort: "high" })
})

it("replaces the model written in the session's own command, and an empty one means the engine's default", async () => {
  task = taskFixture({ command: "claude --model sonnet" })
  await run("--model", "opus")
  await run("--model", "")
  expect(host.launches.map((line) => line.match(/--model \S+/g))).toEqual([["--model opus"], ["--model default"]])
})

it("a tab on an engine of its own keeps the change to itself", async () => {
  seed({ vendor: "claude" })
  await run("--model", "opus")
  expect(row()).toMatchObject({ model: "opus", sessionId: SID })
  expect(task.model).toBeUndefined()
})

it("text typed into the engine's box and not sent is never thrown away", async () => {
  host.screen = INPUT_SCREEN.replace("❯ ", "❯ half a thought")
  expect((await failure(run("--model", "opus", "--when", "idle"))).code).toBe("ENGINE_DRAFT")
  expect(await run("--model", "opus")).toMatchObject({ applied: "after-turn", queueId: "q-1" })
  expect(queued).toMatchObject([{ restart: { model: "opus" }, held: "draft" }])
  expect(host).toMatchObject({ alive: true, launches: [] })
  expect(task.model).toBeUndefined()
})

it("a running turn is not cut off: the change waits in the queue, or is refused", async () => {
  activity = "running"
  expect(await run("--model", "opus")).toMatchObject({ applied: "after-turn", restarted: false, queueId: "q-1" })
  expect(queued).toMatchObject([{ taskId: "t1", tabId: "tab-1", restart: { model: "opus" } }])
  expect((await failure(run("--model", "opus", "--when", "idle"))).code).toBe("TASK_BUSY")
  expect(host.launches).toEqual([])
})

it("the waiting restart names only what was changed", async () => {
  activity = "running"
  await run("--effort", "medium")
  await run("--model", "", "--effort", "high")
  expect(queued.map((item) => item.text)).toEqual([
    "Switch to medium effort",
    "Switch to the default model and high effort",
  ])
})

it("commands the session left running hold the restart back", async () => {
  host.commands = true
  expect((await failure(run("--effort", "high", "--when", "idle"))).code).toBe("COMMANDS_RUNNING")
  expect(await run("--effort", "high")).toMatchObject({ applied: "after-turn", queueId: "q-1" })
  expect(queued).toMatchObject([{ restart: { effort: "high" }, held: "commands" }])
  expect(host.alive).toBe(true)
})

it("an engine that does not come up goes back to what it ran before, in the same conversation", async () => {
  host.exits = /--model broken/
  expect((await failure(run("--model", "broken"))).code).toBe("RESTART_FAILED")
  expect(host.alive).toBe(true)
  expect(host.launches.at(-1)).toContain(`--resume ${SID}`)
  expect(host.launches.at(-1)).not.toContain("broken")
  expect(task.model || undefined).toBeUndefined()
})

it("a session nobody has written in yet starts again with the id it had", async () => {
  rmSync(transcript)
  host.exits = /--resume/
  await run("--model", "opus")
  expect(host.launches.at(-1)).toContain(`--session-id ${SID}`)
  expect(host.alive).toBe(true)
})

it("a stopped engine gets the change at its next start", async () => {
  host.alive = false
  expect(await run("--model", "opus")).toMatchObject({ applied: "next-start", restarted: false })
  expect(task.model).toBe("opus")
  expect(host.launches).toEqual([])
})
