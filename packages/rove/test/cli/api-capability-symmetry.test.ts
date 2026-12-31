import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { describeLost } from "@sma1lboy/rove-core/orchestrator/errors.ts"
import { publishCliTabSnapshot } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { describe, expect, it, vi } from "vitest"
import { FakeClient, expectApiError, recordingTearDown, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"
import { mintEngineTab, tabsDaemon } from "./tabs-daemon-fake.ts"

describe("issue-delete", () => {
  it("sends the store's delete op, the same one the kanban page's `d` runs", async () => {
    const client = new FakeClient({ "issue.mutate": () => ({ issues: [], nextId: 4 }) })
    await invokeVerb("issue-delete", ["--repo", "/repo/x", "--id", "3"], { client, runtime: stubRuntime() })
    expect(client.requests).toEqual([
      { name: "issue.mutate", payload: { repoRoot: "/repo/x", op: { type: "delete", id: 3 } } },
    ])
  })
})

describe("note-delete", () => {
  it("addresses the note by ID, not by its position in the list", async () => {
    const client = new FakeClient({ "note.delete": () => ({ deleted: false }) })
    const res = (await invokeVerb("note-delete", ["--repo", "/repo/x", "--id", "1"], {
      client,
      runtime: stubRuntime(),
    })) as { deleted: boolean }
    expect(res.deleted).toBe(false)
    expect(client.requests).toEqual([{ name: "note.delete", payload: { repo: "/repo/x", id: 1 } }])
  })
})

describe("delete --group", () => {
  const round = [
    taskFixture({ id: "a", groupId: "g1" }),
    taskFixture({ id: "b", groupId: "g1" }),
    taskFixture({ id: "c", groupId: "OTHER" }),
  ]

  it("deletes every sibling of the round and nothing outside it", async () => {
    const client = new FakeClient({
      "task.list": () => ({ tasks: round }),
      "task.delete": (payload) => ({ taskId: (payload as { taskId: string }).taskId, queued: true }),
    })
    const { killed, tearDownSession } = recordingTearDown()
    const res = (await invokeVerb("delete", ["--group", "g1"], {
      client,
      runtime: stubRuntime({ tearDownSession }),
    })) as { groupId: string; count: number; failures: number; results: Array<{ taskId: string; status: string }> }

    expect(res).toMatchObject({ groupId: "g1", count: 2, failures: 0 })
    expect(res.results.map((r) => r.taskId)).toEqual(["a", "b"])
    expect(killed).toEqual(["a", "b"])
  })

  it("records a sibling's refusal instead of aborting the rest of the round", async () => {
    const client = new FakeClient({
      "task.list": () => ({ tasks: round }),
      "task.delete": (payload) => {
        if ((payload as { taskId: string }).taskId === "a") throw new Error("DIRTY_WORKTREE: worktree has changes")
        return { taskId: "b", queued: true }
      },
    })
    const { tearDownSession } = recordingTearDown()
    const res = (await invokeVerb("delete", ["--group", "g1"], {
      client,
      runtime: stubRuntime({ tearDownSession }),
    })) as { failures: number; results: Array<{ taskId: string; status: string; code?: string; error?: string }> }

    expect(res.failures).toBe(1)
    expect(res.results[0]).toMatchObject({ taskId: "a", status: "failed", code: "DIRTY_WORKTREE" })
    expect(res.results[1]).toMatchObject({ taskId: "b", status: "queued" })
  })

  it("refuses a group nobody is in rather than reporting an empty success", async () => {
    const client = new FakeClient({ "task.list": () => ({ tasks: round }) })
    await expectApiError(
      () => invokeVerb("delete", ["--group", "nope"], { client, runtime: stubRuntime() }),
      "TASK_NOT_FOUND",
    )
  })

  it("rejects --task-id and --group together, and neither at all", async () => {
    const client = new FakeClient({})
    await expectApiError(
      () => invokeVerb("delete", ["--task-id", "a", "--group", "g1"], { client, runtime: stubRuntime() }),
      "BAD_FLAG",
    )
    await expectApiError(() => invokeVerb("delete", [], { client, runtime: stubRuntime() }), "MISSING_TARGET")
  })
})

describe("remove-worktree", () => {
  it("removes the DIRECTORY through the same RPC the Worktrees page uses, keeping task and branch", async () => {
    const client = new FakeClient({
      "task.get": () => ({ task: taskFixture({ id: "t1", worktreePath: "/wt/t1", branch: "feat/x" }) }),
      "worktree.remove": () => ({ removed: true }),
    })
    const res = await invokeVerb("remove-worktree", ["--task-id", "t1"], { client, runtime: stubRuntime() })
    expect(client.requests[1]).toEqual({ name: "worktree.remove", payload: { path: "/wt/t1", force: false } })
    expect(res).toMatchObject({ taskId: "t1", worktreePath: "/wt/t1", branch: "feat/x", removed: true })
    expect(client.requests.some((r) => r.name === "task.delete")).toBe(false)
  })

  it("--force prints what no snapshot can hold before the removal is forced, and answers with it", async () => {
    const lost = { names: ["db.bin"], reason: "No space left on device" }
    const said: string[] = []
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation((text) => said.push(String(text)) > 0)
    const client = new FakeClient({
      "task.get": () => ({ task: taskFixture({ worktreePath: "/wt/t1" }) }),
      "worktree.remove": (payload) => {
        const { force } = payload as { force: boolean }
        if (!force) throw new Error(`DIRTY_WORKTREE: /wt/t1 has x; ${describeLost(lost)}`)
        said.push("removed")
        return { removed: true, lost }
      },
    })
    const answer = await invokeVerb("remove-worktree", ["--task-id", "t1", "--force"], {
      client,
      runtime: stubRuntime(),
    })
    stderr.mockRestore()
    expect(said).toEqual([expect.stringContaining("db.bin (No space left on device)"), "removed"])
    expect(answer).toMatchObject({ removed: true, lost })
  })

  it("refuses the project's own checkout rather than deleting a user's repo", async () => {
    const client = new FakeClient({
      "task.get": () => ({ task: taskFixture({ repo: "/repo/x", worktreePath: "/repo/x" }) }),
    })
    await expectApiError(
      () => invokeVerb("remove-worktree", ["--task-id", "t1"], { client, runtime: stubRuntime() }),
      "BASE_CHECKOUT",
    )
  })

  it("refuses the worktree the caller is running from — an agent would delete its own cwd", async () => {
    const cwd = process.cwd()
    const client = new FakeClient({ "task.get": () => ({ task: taskFixture({ worktreePath: cwd }) }) })
    await expectApiError(
      () => invokeVerb("remove-worktree", ["--task-id", "t1"], { client, runtime: stubRuntime() }),
      "CALLER_WORKTREE",
    )
  })

  it("says so when the task never materialized one", async () => {
    const client = new FakeClient({ "task.get": () => ({ task: taskFixture({ worktreePath: "" }) }) })
    await expectApiError(
      () => invokeVerb("remove-worktree", ["--task-id", "t1"], { client, runtime: stubRuntime() }),
      "NO_WORKTREE",
    )
  })
})

describe("update --tab", () => {
  async function seedTabs(taskId: string, broadcast: Record<string, () => unknown> = {}) {
    const daemon = tabsDaemon({ extra: broadcast })
    await publishCliTabSnapshot(daemon.client, taskId)
    const tabId = await mintEngineTab(daemon.client, taskId)
    daemon.requests.length = 0
    return { daemon, tabId }
  }

  it("renames through the daemon's tab store, then broadcasts for older listeners", async () => {
    const { daemon, tabId } = await seedTabs("rename-both", {
      "terminalTab.rename": () => ({ ok: true, clients: 2 }),
    })
    const res = await invokeVerb("update", ["--task-id", "rename-both", "--tab", tabId, "--title", "e2e"], {
      client: daemon.client,
      runtime: stubRuntime(),
    })
    expect(daemon.tabs("rename-both")?.tabs.find((t) => t.id === tabId)?.title).toBe("e2e")
    expect(daemon.requests).toEqual(["tabs.get", "tabs.apply", "terminalTab.rename"])
    expect(daemon.applied.at(-1)).toEqual({
      taskId: "rename-both",
      ops: [{ op: "patch", id: tabId, set: { title: "e2e" } }],
    })
    expect(res).toMatchObject({ taskId: "rename-both", tabId, title: "e2e", renamed: true, clients: 2 })
  })

  it("refuses a tab id the daemon does not hold instead of broadcasting into nothing", async () => {
    const { daemon } = await seedTabs("rename-missing")
    await expectApiError(
      () =>
        invokeVerb("update", ["--task-id", "rename-missing", "--tab", "tab-9", "--title", "x"], {
          client: daemon.client,
          runtime: stubRuntime(),
        }),
      "TAB_NOT_FOUND",
    )
    expect(daemon.requests).toEqual(["tabs.get"])
  })
})
