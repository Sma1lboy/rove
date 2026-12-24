import { describe, expect, it, vi } from "vitest"
import { SERIALIZED_TASK, TASK, dispatch, fakeCtx } from "./handler-test-context.ts"

describe("daemon handler registry — tasks, issues, worktrees", () => {
  describe("task.list", () => {
    it("returns the serialized tasks plus the active task id", async () => {
      const { ctx } = fakeCtx({
        listTasks: () => [TASK],
        activeTaskSignal: () => () => "t-active",
      })
      await expect(dispatch("task.list", {}, ctx)).resolves.toEqual({
        tasks: [SERIALIZED_TASK],
        activeTaskId: "t-active",
      })
    })
  })

  describe("task CRUD", () => {
    it("task.create returns { taskId, task } and forwards normalized options", async () => {
      const calls: unknown[] = []
      const { ctx } = fakeCtx({
        createTask: async (opts: unknown) => {
          calls.push(opts)
          return TASK
        },
      })
      const result = await dispatch("task.create", { repo: "/repo", title: "demo task" }, ctx)
      expect(result).toEqual({ taskId: "t1", task: SERIALIZED_TASK })
      expect(calls).toEqual([
        { repo: "/repo", title: "demo task", branch: undefined, baseRef: undefined, vendor: undefined },
      ])
    })

    it("task.create without repo fails with the exact legacy wording", async () => {
      const { ctx } = fakeCtx({
        createTask: async () => {
          throw new Error("must not be called")
        },
      })
      await expect(dispatch("task.create", {}, ctx)).rejects.toThrow("repo is required")
    })

    it("task.get returns the serialized task, and the not-found error keeps its wording", async () => {
      const { ctx } = fakeCtx({ getTask: (id: string) => (id === "t1" ? TASK : undefined) })
      await expect(dispatch("task.get", { taskId: "t1" }, ctx)).resolves.toEqual({ task: SERIALIZED_TASK })
      await expect(dispatch("task.get", { taskId: "nope" }, ctx)).rejects.toThrow("task not found: nope")
      await expect(dispatch("task.get", {}, ctx)).rejects.toThrow("taskId is required")
    })

    it("task.delete durably prepares, clears activity, and enqueues background cleanup", async () => {
      const prepared: unknown[] = []
      const { ctx, rec } = fakeCtx({
        prepareTaskDeletion: async (id: string, opts: unknown) => {
          prepared.push([id, opts])
          return true
        },
      })
      await expect(dispatch("task.delete", { taskId: "t1", force: true }, ctx)).resolves.toEqual({
        taskId: "t1",
        queued: true,
      })
      expect(prepared).toEqual([["t1", { force: true }]])
      expect(rec.cleared).toEqual(["t1"])
      expect(rec.inboxTaskDeleted).toEqual(["t1"])
      expect(rec.deletions).toEqual(["t1"])
    })

    it("task.delete says which checkpoints were not handed over", async () => {
      const left = { taskId: "t1", to: "t2", count: 2 }
      const { ctx } = fakeCtx({
        prepareTaskDeletion: async (_id: string, _opts: unknown, tell: (one: typeof left) => void) => {
          tell(left)
          return true
        },
      })
      await expect(dispatch("task.delete", { taskId: "t1" }, ctx)).resolves.toMatchObject({ checkpointsLeft: [left] })
    })

    it("task.delete unlinks the deleted task's issue and republishes the board", async () => {
      const { ctx, rec } = fakeCtx({
        getTask: () => TASK,
        prepareTaskDeletion: async () => true,
      })
      await dispatch("task.delete", { taskId: "t1" }, ctx)
      expect(rec.issueCalls).toEqual([{ method: "unlinkTask", repo: "/repo", op: { taskId: "t1" } }])
      expect(rec.published).toEqual([
        { channel: "issue.snapshot", payload: { repoRoot: "/repo", exists: true, nextId: 2, issues: [] } },
      ])
    })

    it("task.delete survives an issue store that throws on unlink", async () => {
      const { ctx, rec } = fakeCtx({ getTask: () => TASK, prepareTaskDeletion: async () => true })
      ;(ctx.issues as unknown as { unlinkTask: () => Promise<never> }).unlinkTask = () => {
        throw new Error("disk on fire")
      }
      await expect(dispatch("task.delete", { taskId: "t1" }, ctx)).resolves.toEqual({ taskId: "t1", queued: true })
      expect(rec.deletions).toEqual(["t1"])
    })

    it("task.delete refuses a dirty worktree before any destructive step", async () => {
      const { ctx, rec } = fakeCtx({
        prepareTaskDeletion: async () => {
          throw new Error("refused: DIRTY_WORKTREE")
        },
      })
      await expect(dispatch("task.delete", { taskId: "t1" }, ctx)).rejects.toThrow("DIRTY_WORKTREE")
      expect(rec.cleared).toEqual([])
      expect(rec.inboxTaskDeleted).toEqual([])
      expect(rec.deletions).toEqual([])
    })

    it("task.delete audits the caller's verified session, refusal included", async () => {
      const lines: string[] = []
      const spy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
        lines.push(String(chunk))
        return true
      })
      const { ctx } = fakeCtx({
        getTask: () => ({ id: "t1", title: "live work", kind: "task", branch: "feat/x", worktreePath: "/wt/x" }),
        prepareTaskDeletion: async () => {
          throw new Error("refused: DIRTY_WORKTREE")
        },
      })
      await expect(
        dispatch("task.delete", { taskId: "t1", requestedByTaskId: "01CALLER", requestedByTabId: "tab-3" }, ctx),
      ).rejects.toThrow("DIRTY_WORKTREE")
      spy.mockRestore()

      const log = lines.join("")
      expect(log).toContain("task-deletion-audit")
      expect(log).toContain("requested task t1")
      expect(log).toContain("by=01CALLER::tab-3")
      expect(log).toContain("/wt/x")
    })

    it("task.delete does not enqueue an unknown task", async () => {
      const { ctx, rec } = fakeCtx({ prepareTaskDeletion: async () => false })
      await expect(dispatch("task.delete", { taskId: "missing" }, ctx)).resolves.toEqual({
        taskId: "missing",
        queued: false,
      })
      expect(rec.deletions).toEqual([])
      expect(rec.inboxTaskDeleted).toEqual(["missing"])
    })
  })

  describe("issues", () => {
    it("issue.list and issue.mutate delegate to the daemon-owned issue store", async () => {
      const { ctx, rec } = fakeCtx()
      await expect(dispatch("issue.list", { repoRoot: "/repo" }, ctx)).resolves.toEqual({
        repoRoot: "/repo",
        exists: false,
        nextId: 1,
        issues: [],
      })
      await expect(
        dispatch("issue.mutate", { repoRoot: "/repo", op: { type: "setStatus", id: 8, status: "done" } }, ctx),
      ).resolves.toEqual({ repoRoot: "/repo", exists: true, nextId: 2, issues: [] })
      expect(rec.issueCalls).toEqual([
        { method: "list", repo: "/repo" },
        { method: "mutate", repo: "/repo", op: { type: "setStatus", id: 8, status: "done" } },
      ])
      expect(rec.published).toEqual([
        {
          channel: "issue.snapshot",
          payload: { repoRoot: "/repo", exists: true, nextId: 2, issues: [] },
        },
      ])
    })

    it("issue.mutate refuses a link to a task that does not exist", async () => {
      const { ctx, rec } = fakeCtx({ getTask: () => undefined })
      await expect(
        dispatch("issue.mutate", { repoRoot: "/repo", op: { type: "link", id: 1, taskId: "NOPE" } }, ctx),
      ).rejects.toThrow("task not found: NOPE")
      expect(rec.issueCalls).toEqual([])
      expect(rec.published).toEqual([])
    })

    it("issue.mutate refuses an update whose taskId names no task, before writing the title", async () => {
      const { ctx, rec } = fakeCtx({ getTask: () => undefined })
      await expect(
        dispatch(
          "issue.mutate",
          { repoRoot: "/repo", op: { type: "update", id: 1, title: "Renamed", taskId: "NOPE" } },
          ctx,
        ),
      ).rejects.toThrow("task not found: NOPE")
      expect(rec.issueCalls).toEqual([])
      expect(rec.published).toEqual([])
    })
  })

  describe("task.ensureWorktree", () => {
    it("returns { worktreePath } from the orchestrator", async () => {
      const { ctx } = fakeCtx({ ensureWorktree: async (id: string) => `/worktrees/${id}` })
      await expect(dispatch("task.ensureWorktree", { taskId: "t1" }, ctx)).resolves.toEqual({
        worktreePath: "/worktrees/t1",
      })
    })

    it("publishes task.jobs running → done around a successful materialisation", async () => {
      let publishedWhenWorkStarted = -1
      const { ctx, rec } = fakeCtx({
        ensureWorktree: async (id: string) => {
          publishedWhenWorkStarted = rec.published.length
          return `/worktrees/${id}`
        },
      })
      await dispatch("task.ensureWorktree", { taskId: "t1" }, ctx)
      expect(publishedWhenWorkStarted).toBe(1)
      expect(rec.published).toEqual([
        { channel: "task.jobs", payload: { taskId: "t1", kind: "ensureWorktree", phase: "running" } },
        { channel: "task.jobs", payload: { taskId: "t1", kind: "ensureWorktree", phase: "done" } },
      ])
    })

    it("publishes the checkout's percents as running frames before done", async () => {
      const { ctx, rec } = fakeCtx({
        ensureWorktree: async (id: string, opts?: { onProgress?: (percent: number) => void }) => {
          opts?.onProgress?.(40)
          opts?.onProgress?.(100)
          return `/worktrees/${id}`
        },
      })
      await dispatch("task.ensureWorktree", { taskId: "t1" }, ctx)
      expect(rec.published.map((p) => p.payload)).toEqual([
        { taskId: "t1", kind: "ensureWorktree", phase: "running" },
        { taskId: "t1", kind: "ensureWorktree", phase: "running", progress: 40 },
        { taskId: "t1", kind: "ensureWorktree", phase: "running", progress: 100 },
        { taskId: "t1", kind: "ensureWorktree", phase: "done" },
      ])
    })

    it("publishes task.jobs running → error (with the message) when the orchestrator throws, and rethrows", async () => {
      const { ctx, rec } = fakeCtx({
        ensureWorktree: async () => {
          throw new Error("git worktree add failed")
        },
      })
      await expect(dispatch("task.ensureWorktree", { taskId: "t1" }, ctx)).rejects.toThrow("git worktree add failed")
      expect(rec.published).toEqual([
        { channel: "task.jobs", payload: { taskId: "t1", kind: "ensureWorktree", phase: "running" } },
        {
          channel: "task.jobs",
          payload: { taskId: "t1", kind: "ensureWorktree", phase: "error", error: "git worktree add failed" },
        },
      ])
    })
  })
})

describe("daemon handler registry — child tasks", () => {
  it("task.spawn shares the directory only when asked, and rebuilds the dispatcher from its two ids", async () => {
    const calls: unknown[] = []
    const { ctx } = fakeCtx({
      spawnChildTask: async (input: unknown) => {
        calls.push(input)
        return { task: TASK, parentDirty: true, sharedLinks: ["linked"] }
      },
    })

    const result = await dispatch(
      "task.spawn",
      { parentTaskId: "p1", worktree: false, dispatcherTaskId: "d1", dispatcherTabId: "tab-2" },
      ctx,
    )

    expect(result).toEqual({ taskId: "t1", task: SERIALIZED_TASK, parentDirty: true, sharedLinks: ["linked"] })
    expect(calls).toEqual([
      expect.objectContaining({ parentTaskId: "p1", worktree: false, dispatcher: { taskId: "d1", tabId: "tab-2" } }),
    ])
  })

  it("task.spawn gives the child its own worktree by default", async () => {
    const calls: Array<{ worktree: boolean }> = []
    const { ctx } = fakeCtx({
      spawnChildTask: async (input: { worktree: boolean }) => {
        calls.push(input)
        return { task: TASK, parentDirty: false, sharedLinks: [] }
      },
    })

    await dispatch("task.spawn", { parentTaskId: "p1" }, ctx)

    expect(calls.map((c) => c.worktree)).toEqual([true])
  })

  it("task.delete with cascade releases and enqueues every descendant, deepest first", async () => {
    const tree = [
      { ...TASK, id: "top" },
      { ...TASK, id: "mid", parentTaskId: "top" },
      { ...TASK, id: "leaf", parentTaskId: "mid" },
      { ...TASK, id: "other" },
    ]
    const prepared: unknown[] = []
    const { ctx, rec } = fakeCtx({
      listTasks: () => tree,
      getTask: (id: string) => tree.find((t) => t.id === id),
      prepareTaskDeletion: async (id: string, opts: unknown) => {
        prepared.push([id, opts])
        return true
      },
    })

    const result = await dispatch("task.delete", { taskId: "top", cascade: true }, ctx)

    expect(result).toEqual({ taskId: "top", queued: true, deleted: ["leaf", "mid", "top"] })
    expect(prepared).toEqual([["top", { cascade: true }]])
    expect(rec.deletions).toEqual(["leaf", "mid", "top"])
    expect(rec.inboxTaskDeleted).toEqual(["leaf", "mid", "top"])
  })

  it("task.delete tells the caller which PTYs to spare for a surviving aliased child, and which to add", async () => {
    const tree = [
      { ...TASK, id: "p" },
      { ...TASK, id: "keeps", parentTaskId: "p", ptyAlias: { taskId: "p", tabId: "tab-2" } },
      { ...TASK, id: "goes", parentTaskId: "p", ptyAlias: { taskId: "p", tabId: "tab-3" } },
    ]
    const { ctx } = fakeCtx({
      listTasks: () => tree,
      getTask: (id: string) => tree.find((t) => t.id === id),
      prepareTaskDeletion: async () => true,
    })

    const parent = await dispatch("task.delete", { taskId: "p" }, ctx)
    expect(parent).toEqual({
      taskId: "p",
      queued: true,
      teardown: { p: { spare: ["p::tab-2", "p::tab-3"], also: [] } },
    })

    const child = await dispatch("task.delete", { taskId: "goes" }, ctx)
    expect(child).toEqual({ taskId: "goes", queued: true, teardown: { goes: { spare: [], also: ["p::tab-3"] } } })
  })
})

describe("task.addSessionPr", () => {
  it("attaches the canonical url and replies with it", async () => {
    const calls: unknown[][] = []
    const { ctx } = fakeCtx({
      getTask: () => TASK,
      addSessionPr: async (...args: unknown[]) => void calls.push(args),
    })
    const url = "https://github.com/o/r/pull/9/files#diff-1"
    await expect(dispatch("task.addSessionPr", { taskId: "t1", url }, ctx)).resolves.toEqual({
      taskId: "t1",
      url: "https://github.com/o/r/pull/9",
    })
    expect(calls).toEqual([["t1", "https://github.com/o/r/pull/9"]])
  })

  it("refuses a link that is not a GitHub PR, and an unknown task, without attaching", async () => {
    const addSessionPr = vi.fn(async () => {})
    const { ctx } = fakeCtx({ getTask: (id: string) => (id === "t1" ? TASK : undefined), addSessionPr })
    await expect(
      dispatch("task.addSessionPr", { taskId: "t1", url: "https://github.com/o/r/issues/9" }, ctx),
    ).rejects.toThrow(/pull/)
    await expect(
      dispatch("task.addSessionPr", { taskId: "nope", url: "https://github.com/o/r/pull/9" }, ctx),
    ).rejects.toThrow(/task not found/)
    expect(addSessionPr).not.toHaveBeenCalled()
  })
})
