import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { remoteWorkspacesRoot } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { expect, it, vi } from "vitest"
import { FakeClient, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"
const forward = vi.hoisted(() => vi.fn())
vi.mock("@sma1lboy/rove-core/machines/forward.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@sma1lboy/rove-core/machines/forward.ts")>()),
  forwardVerb: forward,
  requireMachine: (alias: string) => ({ alias }),
}))
vi.mock("@sma1lboy/rove-core/machines/remote-workspace.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@sma1lboy/rove-core/machines/remote-workspace.ts")>()),
  linkedWorktree: (path: string) => ({
    machine: path.endsWith("c") ? "other" : "dev",
    taskId: `remote-${path.slice(-1)}`,
  }),
}))
const client = new FakeClient({
  "task.get": (payload) => {
    const id = (payload as { taskId: string }).taskId
    return { task: taskFixture({ id, worktreePath: `${remoteWorkspacesRoot()}/${id}`, vendor: "claude" }) }
  },
})
function run(verb: string, ...args: string[]) {
  return invokeVerb(verb, args, { client, runtime: stubRuntime() })
}

it("uses the linked task ids and keeps a local writer's identity", async () => {
  forward.mockResolvedValueOnce({ ok: true, result: { taskId: "remote-a", verdict: "PASS" } })
  await expect(run("verify", "--task-id", "a", "--if-risky", "--repair")).resolves.toMatchObject({
    taskId: "a",
    remoteTaskId: "remote-a",
    writerVendor: "claude",
  })
  expect(forward).toHaveBeenCalledWith(
    { alias: "dev" },
    "verify",
    expect.objectContaining({ "task-id": "remote-a", engine: "codex", "if-risky": "true" }),
  )
  expect(forward.mock.calls[0]?.[2]).not.toHaveProperty("repair")
  forward.mockResolvedValueOnce({ ok: true, result: { pairs: [] } })
  await expect(run("integrate", "--task-ids", "a,b")).resolves.toMatchObject({
    machine: "dev",
    remoteTaskIds: { a: "remote-a", b: "remote-b" },
  })
  expect(forward).toHaveBeenCalledWith(
    { alias: "dev" },
    "integrate",
    expect.objectContaining({ "task-ids": "remote-a,remote-b" }),
  )
})
it("refuses a mixed host batch and never forwards an implicit shell command", async () => {
  forward.mockClear()
  await expect(run("integrate", "--task-ids", "a,c")).rejects.toMatchObject({ code: "MIXED_MACHINES" })
  await expect(run("integrate", "--task-ids", "a,b", "--check", "bun test")).rejects.toMatchObject({
    code: "REMOTE_CHECK_REQUIRES_MACHINE",
  })
  expect(forward).not.toHaveBeenCalled()
})
it("empties a file on the other machine, and never takes a forgotten --text for that", async () => {
  forward.mockClear()
  forward.mockResolvedValueOnce({ ok: true, result: { rev: "r2" } })
  await run("worktree-write", "--task-id=a", "--path=a.ts", "--text=", "--base=r1")
  expect(forward.mock.calls[0]?.[2]).toEqual({ "task-id": "remote-a", path: "a.ts", text: "", base: "r1" })
  await expect(run("worktree-write", "--task-id=a", "--path=a.ts", "--base=r1")).rejects.toMatchObject({
    code: "MISSING_FLAG",
  })
})
it("never says a file is gone, or saved, when the other machine does not answer", async () => {
  forward.mockRejectedValueOnce(new Error("no answer"))
  await expect(run("worktree-text", "--task-id=a", "--path=a.ts")).rejects.toThrow("no answer")
  forward.mockRejectedValueOnce(new Error("no answer"))
  await expect(run("worktree-write", "--task-id=a", "--path=a.ts", "--text=x", "--base=r1")).rejects.toThrow(
    "no answer",
  )
})
