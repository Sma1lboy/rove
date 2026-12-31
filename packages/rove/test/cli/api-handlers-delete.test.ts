import { ApiError, invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { describe, expect, it, vi } from "vitest"
import { FakeClient, recordingTearDown, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

describe("task delete handler", () => {
  it("deletes before stopping orphaned hosted sessions", async () => {
    const order: string[] = []
    const client = new FakeClient({
      "task.delete": () => {
        order.push("rpc")
        return { taskId: "t1", queued: true }
      },
    })
    const { killed, tearDownSession } = recordingTearDown()
    await invokeVerb("delete", ["--task-id", "t1", "--force"], {
      client,
      runtime: stubRuntime({
        tearDownSession: async (id) => {
          order.push("kill")
          await tearDownSession(id)
        },
      }),
    })
    expect(killed).toEqual(["t1"])
    expect(order).toEqual(["rpc", "kill"])
  })

  it("hands the daemon's per-task teardown scope to each hosted-session teardown", async () => {
    const scope = { spare: ["p::tab-2"], also: [] }
    const client = new FakeClient({
      "task.delete": () => ({ taskId: "p", queued: true, deleted: ["c", "p"], teardown: { p: scope } }),
    })
    const seen: Array<[string, unknown]> = []
    await invokeVerb("delete", ["--task-id", "p", "--cascade"], {
      client,
      runtime: stubRuntime({
        tearDownSession: async (id, passed) => {
          seen.push([id, passed])
        },
      }),
    })
    expect(seen).toEqual([
      ["c", undefined],
      ["p", scope],
    ])
  })

  it("prints what no snapshot can hold on stderr, and answers with it", async () => {
    const lost = [{ taskId: "t1", worktreePath: "/wt/t1", names: ["db.bin"] }]
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true)
    const client = new FakeClient({ "task.delete": () => ({ taskId: "t1", queued: true, lost }) })
    const answer = await invokeVerb("delete", ["--task-id", "t1", "--force"], { client, runtime: stubRuntime() })
    expect(stderr.mock.calls.join()).toMatch(/\/wt\/t1: .*db\.bin/)
    stderr.mockRestore()
    expect(answer).toMatchObject({ lost })
  })

  it("keeps the branch by default and passes --delete-branch through as opt-in", async () => {
    const client = new FakeClient({ "task.delete": () => ({ taskId: "t1", queued: true }) })
    const { tearDownSession } = recordingTearDown()
    await invokeVerb("delete", ["--task-id", "t1"], { client, runtime: stubRuntime({ tearDownSession }) })
    expect(client.requests[0].payload).toEqual({ taskId: "t1", force: false, deleteBranch: false })
    expect(client.requests.map((r) => r.name)).toEqual(["task.delete"])
  })

  it("--delete-branch reads the task first, then waits for the removal", async () => {
    const client = new FakeClient({
      "task.get": () => ({ task: taskFixture({ id: "t1", repo: "/nonexistent-repo", branch: "fix/x" }) }),
      "task.delete": () => ({ taskId: "t1", queued: true }),
      "task.list": () => ({ tasks: [] }),
    })
    const { tearDownSession } = recordingTearDown()
    const result = (await invokeVerb("delete", ["--task-id", "t1", "--delete-branch"], {
      client,
      runtime: stubRuntime({ tearDownSession }),
    })) as { status: string; branch?: { branch: string } }

    expect(client.requests.map((r) => r.name)).toEqual(["task.get", "task.delete", "task.list", "task.list"])
    expect(client.requests[1].payload).toEqual({ taskId: "t1", force: false, deleteBranch: true })
    expect(result.status).toBe("removed")
    expect(result.branch).toMatchObject({ branch: "fix/x", deleted: true })
  })

  it("--delete-branch --delete-remote on a row whose branch another task still holds deletes nothing", async () => {
    const holder = taskFixture({ id: "owner", title: "Owner", repo: "/nonexistent-repo", branch: "fix/x" })
    const client = new FakeClient({
      "task.get": () => ({ task: taskFixture({ id: "t1", repo: "/nonexistent-repo", branch: "fix/x" }) }),
      "task.delete": () => ({ taskId: "t1", queued: true }),
      "task.list": () => ({ tasks: [holder] }),
    })
    const { tearDownSession } = recordingTearDown()
    const result = (await invokeVerb("delete", ["--task-id", "t1", "--delete-branch", "--delete-remote"], {
      client,
      runtime: stubRuntime({ tearDownSession }),
    })) as { branch?: { deleted: boolean; keptReason?: string; remote?: { deleted: boolean; error?: string } } }

    expect(result.branch).toMatchObject({ deleted: false, keptReason: expect.stringContaining("Owner") })
    expect(result.branch?.remote).toMatchObject({ deleted: false, error: expect.stringContaining("skipped") })
  })

  it("--wait reports a background removal that failed, with the git error", async () => {
    const client = new FakeClient({
      "task.delete": () => ({ taskId: "t1", queued: true }),
      "task.list": () => ({
        tasks: [
          taskFixture({
            id: "t1",
            deletion: {
              phase: "error",
              force: true,
              requestedAt: "2026-08-31T00:00:00.000Z",
              error: "boom: Directory not empty",
            },
          }),
        ],
      }),
    })
    const { tearDownSession } = recordingTearDown()
    const result = await invokeVerb("delete", ["--task-id", "t1", "--force", "--wait"], {
      client,
      runtime: stubRuntime({ tearDownSession }),
    })
    expect(result).toMatchObject({ queued: true, status: "failed", error: "boom: Directory not empty" })
  })

  it("--wait reports a background removal that succeeded", async () => {
    const client = new FakeClient({
      "task.delete": () => ({ taskId: "t1", queued: true }),
      "task.list": () => ({ tasks: [] }),
    })
    const { tearDownSession } = recordingTearDown()
    const result = await invokeVerb("delete", ["--task-id", "t1", "--force", "--wait"], {
      client,
      runtime: stubRuntime({ tearDownSession }),
    })
    expect(result).toMatchObject({ queued: true, status: "removed" })
  })

  it("without --wait, a refused delete does not look like an accepted one", async () => {
    const { tearDownSession } = recordingTearDown()
    const accepted = await invokeVerb("delete", ["--task-id", "t1", "--force"], {
      client: new FakeClient({ "task.delete": () => ({ taskId: "t1", queued: true }) }),
      runtime: stubRuntime({ tearDownSession }),
    })
    const refused = await invokeVerb("delete", ["--task-id", "gone", "--force"], {
      client: new FakeClient({ "task.delete": () => ({ taskId: "gone", queued: false }) }),
      runtime: stubRuntime({ tearDownSession }),
    })
    expect(accepted).not.toEqual(refused)
    expect(accepted).toMatchObject({ queued: true, status: "queued" })
    expect(refused).toMatchObject({ queued: false, status: "not_found" })
  })

  it("does not stop hosted sessions when the delete RPC is refused (dirty worktree)", async () => {
    const client = new FakeClient({
      "task.delete": () => {
        throw new Error("refused: DIRTY_WORKTREE")
      },
    })
    const { killed, tearDownSession } = recordingTearDown()
    await expect(
      invokeVerb("delete", ["--task-id", "t1"], { client, runtime: stubRuntime({ tearDownSession }) }),
    ).rejects.toThrow("DIRTY_WORKTREE")
    expect(killed).toEqual([])
  })

  it("types the dirty-worktree refusal and points at committing, not at --force", async () => {
    const client = new FakeClient({
      "task.delete": () => {
        throw new Error("DIRTY_WORKTREE: task t1 worktree has uncommitted or untracked changes")
      },
    })
    try {
      await invokeVerb("delete", ["--task-id", "t1"], { client, runtime: stubRuntime() })
      expect.unreachable("should have thrown")
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError)
      const err = error as ApiError
      expect(err.code).toBe("DIRTY_WORKTREE")
      expect(err.data?.taskId).toBe("t1")
      expect(err.data?.nextCommandArgs).toEqual([
        "api",
        "send",
        "--task-id",
        "t1",
        "--prompt",
        "your worktree still holds work that this cleanup would destroy (it may be gitignored, so `git status` will not show it — check `git status --ignored`). Commit it yourself with a proper message, then report back",
      ])
      expect(err.data?.hint).toMatch(/--force/)
    }
  })
})
