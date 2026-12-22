import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { beforeEach, expect, it, vi } from "vitest"
import { FakeClient, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

const forward = vi.hoisted(() => vi.fn())
const link = vi.hoisted(() => ({ value: undefined as { machine: string; taskId: string } | undefined }))
vi.mock("@sma1lboy/rove-core/machines/forward.ts", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  forwardVerb: forward,
  requireMachine: (alias: string) => ({ alias }),
}))
vi.mock("@sma1lboy/rove-core/machines/remote-workspace.ts", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  linkedWorktree: () => link.value,
}))

const task = { ...taskFixture({ id: "a", kind: "dir", worktreePath: "/link" }), workspace: { backend: "remote" } }
let there: Record<string, unknown>
let client: FakeClient
const run = (verb: string, ...args: string[]) =>
  invokeVerb(verb, ["--task-id", "a", ...args], { client, runtime: stubRuntime() })
const sent = () => forward.mock.calls.map((call) => [call[1], call[2]])

beforeEach(() => {
  link.value = { machine: "dev", taskId: "code" }
  there = { id: "code", branch: "feat", worktreePath: "/far/wt" }
  client = new FakeClient({
    "task.get": () => ({ task }),
    "task.land": () => {
      throw new Error("landed here")
    },
    "task.syncBase": () => {
      throw new Error("synced here")
    },
  })
  forward.mockReset()
  forward.mockImplementation(async (_entry, verb) => {
    if (verb === "get-task") return { ok: true, result: { task: there } }
    if (verb === "publish") return { ok: true, result: { branch: "feat", pushed: true, pr: { url: "https://x/9" } } }
    return { ok: true, result: { baseRef: "origin/main", alreadyCurrent: true } }
  })
})

it("land pushes the branch from the computer that has it, once, and never merges", async () => {
  await expect(run("land")).resolves.toMatchObject({ taskId: "a", machine: "dev", pr: { url: "https://x/9" } })
  expect(sent()).toEqual([
    ["get-task", { "task-id": "code" }],
    ["publish", { "task-id": "code" }],
  ])
  await expect(run("sync")).resolves.toMatchObject({ taskId: "a", machine: "dev", alreadyCurrent: true })
})

it("what cannot be done there is refused with the reason, before anything is sent", async () => {
  await expect(run("land", "--strategy", "squash")).rejects.toMatchObject({ code: "BAD_FLAG" })
  await expect(run("land", "--verify")).rejects.toMatchObject({ code: "VERIFY_UNSUPPORTED" })
  link.value = undefined
  await expect(run("land")).rejects.toMatchObject({ code: "NO_WORKTREE" })
  await expect(run("sync")).rejects.toMatchObject({ code: "NO_WORKTREE" })
  expect(forward).not.toHaveBeenCalled()
})

it("a session in someone's own checkout there is not pushed or merged into", async () => {
  there = { ...there, branch: "" }
  await expect(run("land")).rejects.toThrow("existing folder")
  await expect(run("sync")).rejects.toThrow("existing folder")
  expect(sent().every(([verb]) => verb === "get-task")).toBe(true)
})

it("a session over several repositories, or whose files are on a third computer, is not half done", async () => {
  there = { ...there, extraRepos: [{ name: "api" }] }
  await expect(run("land")).rejects.toMatchObject({
    code: "MACHINE_UNSUPPORTED",
    message: expect.stringContaining("2"),
  })
  await run("sync", "--repo", "api")
  expect(sent().at(-1)).toEqual(["sync", { "task-id": "code", repo: "api" }])
  there = { id: "code", branch: "", workspace: { backend: "remote", machine: "third", path: "/x" } }
  await expect(run("land")).rejects.toThrow('"third"')
  expect(sent().map(([verb]) => verb)).not.toContain("publish")
})

it("a computer too old to push says so instead of merging there", async () => {
  forward.mockImplementation(async (_entry, verb) =>
    verb === "get-task"
      ? { ok: true, result: { task: there } }
      : { ok: false, error: { code: "UNKNOWN_VERB", message: "?" } },
  )
  await expect(run("land")).rejects.toMatchObject({ code: "MACHINE_VERSION_SKEW" })
  expect(sent().map(([verb]) => verb)).not.toContain("land")
})
