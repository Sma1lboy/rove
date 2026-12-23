import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type ApiError, invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import type { EngineTab } from "@sma1lboy/rove-core/tabs/terminal-tab-shapes.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { stubRuntime, taskFixture } from "./api-handler-fixtures.ts"
import { type TabsDaemon, tabsDaemon } from "./tabs-daemon-fake.ts"

vi.mock("@sma1lboy/rove-core/engine/session/hosted-session.ts", async (original) => ({
  ...(await original<object>()),
  ensureHostedSessionHost: async () => ({ rpc: { request: async () => ({ sessions: [] }) }, close() {} }),
}))

const SID = "11111111-1111-4111-8111-111111111111"
const at = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString()
const said = (uuid: string, parentUuid: string | null, type: "user" | "assistant", text: string, n: number) =>
  `${JSON.stringify({
    type,
    uuid,
    parentUuid,
    sessionId: SID,
    cwd: "/wt/t1",
    timestamp: at(n),
    message: { role: type, content: type === "user" ? text : [{ type: "text", text }] },
  })}\n`
const TALK =
  said("u1", null, "user", "first", 1) +
  said("a1", "u1", "assistant", "wrote /wt/t1/one.ts", 2) +
  said("u2", "a1", "user", "second", 3) +
  said("a2", "u2", "assistant", "two", 4)

let home: string
let projects: string
let daemon: TabsDaemon
let activity: string
let made: { name: string; payload: Record<string, unknown> }[]
let checkpoints: object[]
let refuse: string | undefined
let engineFails: boolean
let row: Record<string, unknown>
let forked: Record<string, unknown>

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-api-fork-"))
  for (const key of ["HOME", "USERPROFILE", "ROVE_HOME_DIR"]) vi.stubEnv(key, home)
  vi.stubEnv("CLAUDE_CONFIG_DIR", "")
  projects = join(home, ".claude", "projects")
  mkdirSync(join(projects, "-wt-t1"), { recursive: true })
  writeFileSync(join(projects, "-wt-t1", `${SID}.jsonl`), TALK)
  activity = "idle"
  made = []
  refuse = undefined
  engineFails = false
  row = {}
  forked = { worktreePath: "/wt/t2" }
  const key = "t1::tab-1"
  checkpoints = [
    { n: 3, kind: "start", at: at(1), tabId: "tab-1", who: key },
    { n: 4, kind: "start", at: at(3), tabId: "tab-1", who: key },
  ]
  const make = (name: string, task: () => object) => (payload: Record<string, unknown>) => {
    made.push({ name, payload })
    return { task: taskFixture({ id: "t2", ...task() }) }
  }
  const snapshots = <T>(reply: () => T): T => {
    if (refuse) throw new Error(refuse)
    return reply()
  }
  daemon = tabsDaemon({
    seed: {
      t1: {
        tabs: [{ kind: "engine", id: "tab-1", title: null, ordinal: 1, sessionId: SID, spawned: true }],
        activeId: "tab-1",
        nextOrdinal: 2,
      },
    },
    extra: {
      "task.get": () => ({ task: taskFixture(row) }),
      "task.list": () => ({ tasks: [taskFixture(row)] }),
      "debug.inspect": () => ({ activity: { tabs: { t1: { "tab-1": { state: activity, at: 0 } } } } }),
      "task.checkpointList": () => snapshots(() => ({ checkpoints })),
      "task.checkpoint": () => snapshots(() => ({ created: true, checkpoint: { n: 9 } })),
      "task.create": make("task.create", () => forked),
      "task.spawn": make("task.spawn", () => row),
      "task.delete": make("task.delete", () => row),
    },
  })
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

const fork = (...args: string[]) =>
  invokeVerb("fork-from", ["--task-id", "t1", "--tab", "tab-1", ...args], {
    client: daemon.client,
    runtime: stubRuntime({
      reviveTab: async (_client, target, tabId) => {
        if (engineFails) throw new Error("engine is not installed")
        const tab = daemon.tabs(target.id)?.tabs.find((row) => row.id === tabId) as EngineTab
        return { revived: true, resumed: tab.sessionId !== undefined }
      },
    }),
  }) as Promise<Record<string, unknown>>
const copyIn = (folder: string) => {
  const { sessionId } = daemon.tabs("t2")?.tabs[0] as EngineTab
  return sessionId ? readFileSync(join(projects, folder, `${sessionId}.jsonl`), "utf8") : null
}
const original = () => [readFileSync(join(projects, "-wt-t1", `${SID}.jsonl`), "utf8"), daemon.tabs("t1")]

it("a new session gets the conversation before the message and the files from then; the old one is not touched", async () => {
  const before = JSON.stringify(original())
  activity = "running"

  expect(await fork("--message", "u2")).toMatchObject({
    taskId: "t2",
    tabId: "tab-1",
    text: "second",
    files: "then",
    conversation: { available: true },
    started: true,
  })

  expect(made).toMatchObject([{ name: "task.create", payload: { forkFrom: "t1", forkAt: 4 } }])
  const copy = copyIn("-wt-t2")
  expect(copy).toContain("wrote /wt/t2/one.ts")
  expect(copy).not.toMatch(/second|\/wt\/t1/)
  expect(JSON.stringify(original())).toBe(before)
})

it("--through keeps the message and its answer, with the files from the end of that turn", async () => {
  const first = await fork("--message", "u1", "--through")
  expect(first).toMatchObject({ files: "then" })
  expect(first.text).toBeUndefined()
  expect(made[0]?.payload.forkAt).toBe(4)
  expect(copyIn("-wt-t2")).toMatch(/one\.ts/)
  expect(copyIn("-wt-t2")).not.toContain("second")
})

it("after an answer it takes the files from when that turn ended, not what was edited by hand since", async () => {
  const key = "t1::tab-1"
  const [one, two] = checkpoints
  checkpoints = [
    one as object,
    { n: 4, at: at(2), who: "t9::tab-1" },
    { n: 5, kind: "end", at: at(2), who: key },
    { ...two, n: 6 },
    { n: 7, at: at(4), who: key },
    { n: 8, kind: "start", at: at(5), who: "t9::tab-1" },
  ]
  expect(await fork("--message", "u1", "--through")).toMatchObject({ files: "then" })
  expect(await fork("--message", "u2", "--through")).toMatchObject({ files: "then" })
  expect(made.map((row) => row.payload.forkAt)).toEqual([5, 7])
})

it("a turn taken back since does not lend its files to the answer before it", async () => {
  const key = "t1::tab-1"
  writeFileSync(join(projects, "-wt-t1", `${SID}.jsonl`), `${TALK.split("\n").slice(0, 2).join("\n")}\n`)
  checkpoints = [
    { n: 3, kind: "start", at: at(1), who: key },
    { n: 4, at: at(2), who: key },
    { n: 5, kind: "start", at: at(3), who: key },
    { n: 6, at: at(4), who: key },
    { n: 7, kind: "undo", at: at(5), who: key },
    { n: 8, kind: "rewind", at: at(5), who: key },
  ]
  expect(await fork("--message", "u1", "--through")).toMatchObject({ files: "then" })
  checkpoints.splice(1, 1)
  expect(await fork("--message", "u1", "--through")).toMatchObject({ files: "then" })
  expect(made.map((row) => row.payload.forkAt)).toEqual([4, 5])
})

it("a message resent seconds after Esc does not take the stopped turn's files for its own", async () => {
  const soon = (text: string) => text.replace(at(3), new Date(Date.parse(at(1)) + 12_000).toISOString())
  writeFileSync(join(projects, "-wt-t1", `${SID}.jsonl`), soon(TALK))
  checkpoints = [
    { n: 3, kind: "start", at: at(1), who: "t1::tab-1" },
    { n: 4, at: at(4), who: "t1::tab-1" },
  ]
  expect(await fork("--message", "u2")).toMatchObject({ files: "now", text: "second" })
  expect(await fork("--message", "u1")).toMatchObject({ files: "then" })
  expect(made.map((row) => row.payload.forkAt)).toEqual([9, 3])
})

it("an interrupted turn ends where it was stopped", async () => {
  const stopped = said("i1", "a2", "user", "[Request interrupted by user]", 5)
  writeFileSync(join(projects, "-wt-t1", `${SID}.jsonl`), TALK + stopped)
  checkpoints.push({ n: 5, at: at(5), who: "t1::tab-1" })
  expect(await fork("--message", "u2", "--through")).toMatchObject({ files: "then" })
  expect(made[0]?.payload.forkAt).toBe(5)
  expect(copyIn("-wt-t2")).toMatch(/"two"[\s\S]*interrupted by user/)
  await expect(fork("--message", "i1")).rejects.toMatchObject({ code: "MESSAGE_NOT_FOUND" })
})

it("a session opened in a subfolder has its whole worktree renamed in the copy", async () => {
  row = { worktreePath: "/wt/t1/sub" }
  forked = { worktreePath: "/wt/t2", cwdSubpath: "sub" }
  mkdirSync(join(projects, "-wt-t1-sub"))
  writeFileSync(join(projects, "-wt-t1-sub", `${SID}.jsonl`), TALK.replaceAll('"cwd":"/wt/t1"', '"cwd":"/wt/t1/sub"'))
  rmSync(join(projects, "-wt-t1", `${SID}.jsonl`))
  await fork("--message", "u2")
  const copy = copyIn("-wt-t2-sub")
  expect(copy).toContain('"cwd":"/wt/t2/sub"')
  expect(copy).toContain("wrote /wt/t2/one.ts")
  expect(copy).not.toContain("/wt/t1")
})

it("without a snapshot from its end the last answer gets the files as they are now, and a running turn has to end", async () => {
  activity = "running"
  const busy = await fork("--message", "u2", "--through").then(
    () => expect.unreachable(),
    (err: ApiError) => err,
  )
  expect(busy.code).toBe("TASK_BUSY")
  expect(made).toEqual([])

  activity = "idle"
  expect(await fork("--message", "u2", "--through")).toMatchObject({ files: "now" })
  expect(made[0]?.payload.forkAt).toBe(9)
  expect(copyIn("-wt-t2")).toContain('"two"')
})

it("says the files are from now when no snapshot from then is left", async () => {
  checkpoints = []
  expect(await fork("--message", "u2")).toMatchObject({ files: "now" })
  expect(made[0]?.payload.forkAt).toBe(9)
})

it("a session without snapshots of its own gets a new one in the same folder", async () => {
  refuse = "NOT_CHECKPOINTABLE: a directory session"
  expect(await fork("--message", "u2")).toMatchObject({ files: "shared", started: true })
  expect(made).toMatchObject([{ name: "task.spawn", payload: { parentTaskId: "t1", worktree: false } }])
  expect(copyIn("-wt-t1")).toContain("wrote /wt/t1/one.ts")
})

it("before the first message there is no conversation to copy", async () => {
  expect(await fork("--message", "u1")).toMatchObject({ text: "first", started: true })
  expect(copyIn("-wt-t2")).toBeNull()
})

it("keeps the new session when only its engine fails, and removes it when the conversation cannot be copied", async () => {
  engineFails = true
  expect(await fork("--message", "u2")).toMatchObject({ started: false, reason: "engine is not installed" })
  expect(made.map((row) => row.name)).toEqual(["task.create"])

  made = []
  rmSync(join(projects, "-wt-t2"), { recursive: true })
  writeFileSync(join(projects, "-wt-t2"), "in the way")
  await expect(fork("--message", "u2")).rejects.toThrow()
  expect(made).toMatchObject([{ name: "task.create" }, { name: "task.delete", payload: { deleteBranch: true } }])
  expect(existsSync(join(projects, "-wt-t1", `${SID}.jsonl`))).toBe(true)
  expect(readdirSync(join(projects, "-wt-t1"))).toEqual([`${SID}.jsonl`])
})

it("a fork in the original's folder that cannot be filled goes away without asking for the branch to go too", async () => {
  refuse = "NOT_CHECKPOINTABLE: a directory session"
  const ask = daemon.client.request.bind(daemon.client)
  vi.spyOn(daemon.client, "request").mockImplementation((async (name: string, payload: never) => {
    if (name === "tabs.apply") throw new Error("the tab could not be written")
    return ask(name as never, payload)
  }) as never)
  await expect(fork("--message", "u2")).rejects.toThrow("could not be written")
  expect(made.map((row) => row.name)).toEqual(["task.spawn", "task.delete"])
  expect(made[1]?.payload.deleteBranch).toBeFalsy()
})
