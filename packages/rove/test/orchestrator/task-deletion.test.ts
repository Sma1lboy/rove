import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Orchestrator } from "@sma1lboy/rove-core/orchestrator/core.ts"
import {
  DirtyWorktreeError,
  TaskDeletingError,
  WorktreeRemoveFailedError,
} from "@sma1lboy/rove-core/orchestrator/errors.ts"
import { TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import type { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import { type Mock, afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const DURABLE_WRITE_TIMEOUT_MS = 30_000

let home: string
let store: TaskIndexStore
let orch: Orchestrator
let worktrees: {
  pendingWork: ReturnType<typeof vi.fn>
  remove: ReturnType<typeof vi.fn>
  deleteTaskCheckpoints: Mock
}

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "rove-task-deletion-"))
  store = new TaskIndexStore({ homeDir: home })
  await store.load()
  worktrees = {
    pendingWork: vi.fn(async () => ({ dirty: [], ignored: [] })),
    remove: vi.fn(async () => {}),
    deleteTaskCheckpoints: vi.fn(async () => 0),
  }
  orch = new Orchestrator({ store, worktrees: worktrees as unknown as GitWorktreeManager })
})

afterEach(async () => {
  orch.dispose()
  await rm(home, { recursive: true, force: true })
})

async function makeTask(worktreePath = "/wt/task") {
  const task = await orch.createTask({ repo: "/repo", title: "task", vendor: "claude" })
  await store.update(task.id, { worktreePath })
  return orch.getTask(task.id)!
}

describe("durable background task deletion", { timeout: DURABLE_WRITE_TIMEOUT_MS }, () => {
  it("persists queued/running before physical cleanup and removes the task only on success", async () => {
    const task = await makeTask()

    await expect(orch.prepareTaskDeletion(task.id)).resolves.toBe(true)
    expect(orch.getTask(task.id)?.deletion).toMatchObject({ phase: "queued", force: false })
    expect(worktrees.remove).not.toHaveBeenCalled()

    await expect(orch.beginTaskDeletion(task.id)).resolves.toBe(true)
    expect(orch.getTask(task.id)?.deletion?.phase).toBe("running")

    await orch.finishTaskDeletion(task.id)
    expect(worktrees.remove).toHaveBeenCalledWith(
      "/wt/task",
      expect.objectContaining({ force: false, deleteBranch: false }),
    )
    expect(orch.getTask(task.id)).toBeUndefined()
  })

  it("deletes the branch only on explicit deleteBranch opt-in", async () => {
    const task = await makeTask("/wt/opt-in")

    await orch.prepareTaskDeletion(task.id, { deleteBranch: true })
    await orch.beginTaskDeletion(task.id)
    await orch.finishTaskDeletion(task.id)
    expect(worktrees.remove).toHaveBeenCalledWith(
      "/wt/opt-in",
      expect.objectContaining({ force: false, deleteBranch: true }),
    )
  })

  it("drops the task's checkpoint refs after removing its worktree, and a failing cleanup never fails the deletion", async () => {
    const task = await makeTask("/wt/checkpointed")
    worktrees.deleteTaskCheckpoints.mockRejectedValueOnce(new Error("repo gone"))

    await orch.prepareTaskDeletion(task.id)
    await orch.beginTaskDeletion(task.id)
    await orch.finishTaskDeletion(task.id)

    expect(worktrees.deleteTaskCheckpoints).toHaveBeenCalledWith("/repo", String(task.id))
    expect(worktrees.remove.mock.invocationCallOrder[0]).toBeLessThan(
      worktrees.deleteTaskCheckpoints.mock.invocationCallOrder[0] ?? 0,
    )
    expect(orch.getTask(task.id)).toBeUndefined()
  })

  it("a forced delete reports the salvage ref so the loss is recoverable", async () => {
    const salvages: { taskId: string; ref: string }[] = []
    const localStore = new TaskIndexStore({ homeDir: home })
    await localStore.load()
    const localOrch = new Orchestrator({
      store: localStore,
      worktrees: worktrees as unknown as GitWorktreeManager,
      onSalvage: (taskId, salvage) => salvages.push({ taskId: String(taskId), ref: salvage.ref }),
    })
    worktrees.remove.mockImplementationOnce(
      async (_path: string, opts: { onSalvage?: (r: { ref: string; commit: string } | null) => void }) => {
        opts.onSalvage?.({ ref: "refs/rove/salvage/feature-20260830T101500Z", commit: "abc1234" })
      },
    )

    const task = await localOrch.createTask({ repo: "/repo", title: "forced", vendor: "claude" })
    await localStore.update(task.id, { worktreePath: "/wt/salvaged" })
    await localOrch.prepareTaskDeletion(task.id, { force: true })
    await localOrch.beginTaskDeletion(task.id)
    await localOrch.finishTaskDeletion(task.id)
    localOrch.dispose()

    expect(salvages).toEqual([{ taskId: String(task.id), ref: "refs/rove/salvage/feature-20260830T101500Z" }])
  })

  it("an unforced delete with nothing to salvage reports nothing", async () => {
    const salvages: string[] = []
    const localStore = new TaskIndexStore({ homeDir: home })
    await localStore.load()
    const localOrch = new Orchestrator({
      store: localStore,
      worktrees: worktrees as unknown as GitWorktreeManager,
      onSalvage: (_taskId, salvage) => salvages.push(salvage.ref),
    })
    worktrees.remove.mockImplementationOnce(
      async (_path: string, opts: { onSalvage?: (r: null) => void }) => void opts.onSalvage?.(null),
    )

    const task = await localOrch.createTask({ repo: "/repo", title: "clean", vendor: "claude" })
    await localStore.update(task.id, { worktreePath: "/wt/clean" })
    await localOrch.deleteTask(task.id)
    localOrch.dispose()

    expect(salvages).toEqual([])
  })

  it("a half-completed removal COMPLETES the deletion and reports the leftover directory", async () => {
    const residues: { taskId: string; path: string; reason: string }[] = []
    const localStore = new TaskIndexStore({ homeDir: home })
    await localStore.load()
    const localOrch = new Orchestrator({
      store: localStore,
      worktrees: worktrees as unknown as GitWorktreeManager,
      onWorktreeResidue: (taskId, residue) => residues.push({ taskId: String(taskId), ...residue }),
    })
    worktrees.remove.mockImplementationOnce(
      async (_path: string, opts: { onResidue?: (r: { path: string; reason: string }) => void }) => {
        opts.onResidue?.({ path: "/wt/stuck", reason: "Permission denied" })
      },
    )

    const task = await localOrch.createTask({ repo: "/repo", title: "stuck", vendor: "claude" })
    await localStore.update(task.id, { worktreePath: "/wt/stuck" })
    await localOrch.prepareTaskDeletion(task.id, { force: true })
    await localOrch.beginTaskDeletion(task.id)
    await expect(localOrch.finishTaskDeletion(task.id)).resolves.toBeUndefined()

    expect(localOrch.getTask(task.id)).toBeUndefined()
    expect(residues).toEqual([{ taskId: String(task.id), path: "/wt/stuck", reason: "Permission denied" }])
    localOrch.dispose()
  })

  it("a clean removal reports no residue", async () => {
    const residues: string[] = []
    const localStore = new TaskIndexStore({ homeDir: home })
    await localStore.load()
    const localOrch = new Orchestrator({
      store: localStore,
      worktrees: worktrees as unknown as GitWorktreeManager,
      onWorktreeResidue: (_taskId, residue) => residues.push(residue.path),
    })

    const task = await localOrch.createTask({ repo: "/repo", title: "clean", vendor: "claude" })
    await localStore.update(task.id, { worktreePath: "/wt/ok" })
    await localOrch.deleteTask(task.id)
    localOrch.dispose()

    expect(residues).toEqual([])
  })

  it.each([false, true])("deleting a dirty dir task never touches its directory (force=%s)", async (force) => {
    const task = await orch.createTask({ repo: "/repo", title: "dir", vendor: "claude" })
    await store.update(task.id, { worktreePath: "/home/me/project", kind: "dir" })
    worktrees.pendingWork.mockResolvedValueOnce({ dirty: ["notes.md"], ignored: [] })

    await expect(orch.prepareTaskDeletion(task.id, { force })).resolves.toBe(true)
    await orch.beginTaskDeletion(task.id)
    await orch.finishTaskDeletion(task.id)

    expect(orch.getTask(task.id)).toBeUndefined()
    expect(worktrees.remove).not.toHaveBeenCalled()
  })

  it("force does not escalate into branch deletion", async () => {
    const task = await makeTask("/wt/forced")
    worktrees.pendingWork.mockResolvedValue({ dirty: ["notes.md"], ignored: [] })

    await orch.prepareTaskDeletion(task.id, { force: true })
    await orch.beginTaskDeletion(task.id)
    await orch.finishTaskDeletion(task.id)
    expect(worktrees.remove).toHaveBeenCalledWith(
      "/wt/forced",
      expect.objectContaining({ force: true, deleteBranch: false }),
    )
  })

  it("keeps a visible error after cleanup failure and supports an explicit retry", async () => {
    const task = await makeTask()
    worktrees.remove.mockRejectedValueOnce(new Error("locked"))

    await orch.prepareTaskDeletion(task.id, { force: true })
    await orch.beginTaskDeletion(task.id)
    await expect(orch.finishTaskDeletion(task.id)).rejects.toThrow(WorktreeRemoveFailedError)
    expect(orch.getTask(task.id)?.deletion).toMatchObject({
      phase: "error",
      force: true,
      error: expect.stringContaining("locked"),
    })

    await orch.prepareTaskDeletion(task.id, { force: true })
    expect(orch.getTask(task.id)?.deletion).toMatchObject({ phase: "queued", force: true })
    await orch.beginTaskDeletion(task.id)
    await orch.finishTaskDeletion(task.id)
    expect(orch.getTask(task.id)).toBeUndefined()
  })

  it("runs the dirty-worktree guard before accepting and force bypasses it", async () => {
    const task = await makeTask("/wt/dirty")
    worktrees.pendingWork.mockResolvedValue({ dirty: ["notes.md"], ignored: [] })

    await expect(orch.prepareTaskDeletion(task.id)).rejects.toThrow(DirtyWorktreeError)
    expect(orch.getTask(task.id)?.deletion).toBeUndefined()
    expect(worktrees.remove).not.toHaveBeenCalled()
    await expect(orch.prepareTaskDeletion(task.id, { force: true })).resolves.toBe(true)
    expect(worktrees.pendingWork).toHaveBeenCalledTimes(1)
    expect(orch.getTask(task.id)?.deletion?.force).toBe(true)
  })

  it("orphaned worktree (dirty probe fails) still queues and completes cleanup", async () => {
    const task = await makeTask("/wt/gone")
    worktrees.pendingWork.mockRejectedValue(new Error("ENOENT: no such file or directory"))

    await expect(orch.prepareTaskDeletion(task.id)).resolves.toBe(true)
    await orch.beginTaskDeletion(task.id)
    await orch.finishTaskDeletion(task.id)
    expect(worktrees.remove).toHaveBeenCalledWith(
      "/wt/gone",
      expect.objectContaining({ force: false, deleteBranch: false }),
    )
    expect(orch.getTask(task.id)).toBeUndefined()
  })

  it("rejects focus and worktree materialization once deletion is accepted", async () => {
    const task = await makeTask("")
    await orch.prepareTaskDeletion(task.id)

    await expect(orch.setActiveTask(task.id)).rejects.toThrow(TaskDeletingError)
    await expect(orch.ensureWorktree(task.id)).rejects.toThrow(TaskDeletingError)
  })
})

describe("dir tasks on the daemon's prepare→begin→finish path", { timeout: DURABLE_WRITE_TIMEOUT_MS }, () => {
  it("NEVER removes the user's own directory, and never probes it for dirt", async () => {
    const dir = await mkdtemp(join(tmpdir(), "rove-user-dir-"))
    try {
      const task = await orch.openDirectoryTask({ dir })
      worktrees.pendingWork.mockResolvedValue({ dirty: ["notes.md"], ignored: [] })

      await expect(orch.prepareTaskDeletion(task.id)).resolves.toBe(true)
      await expect(orch.beginTaskDeletion(task.id)).resolves.toBe(true)
      await orch.finishTaskDeletion(task.id)

      expect(worktrees.remove).not.toHaveBeenCalled()
      expect(worktrees.pendingWork).not.toHaveBeenCalled()
      expect(orch.getTask(task.id)).toBeUndefined()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it("force + deleteBranch on a dir task still removes nothing on disk", async () => {
    const dir = await mkdtemp(join(tmpdir(), "rove-user-dir-"))
    try {
      const task = await orch.openDirectoryTask({ dir })
      await orch.prepareTaskDeletion(task.id, { force: true, deleteBranch: true })
      await orch.beginTaskDeletion(task.id)
      await orch.finishTaskDeletion(task.id)

      expect(worktrees.remove).not.toHaveBeenCalled()
      expect(orch.getTask(task.id)).toBeUndefined()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
