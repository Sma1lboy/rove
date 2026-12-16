import { TaskDeletingError } from "@sma1lboy/rove-core/orchestrator/errors.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { describe, expect, test, vi } from "vitest"
import {
  activateWorkspaceTask,
  activationErrorMessage,
  firstSelectableTask,
} from "../../src/tui-react/workspace/hooks/use-task-selection"

function task(id: string, worktreePath: string): Task {
  return {
    id: toTaskId(id),
    title: id,
    repo: "/repo",
    branch: "main",
    worktreePath,
    kind: "task",
    status: "backlog",
    pinned: false,
    vendor: "claude",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  }
}

describe("pure-TUI workspace task activation", () => {
  test("selects a task on another machine without trying to materialize it here", async () => {
    const ensureWorktree = vi.fn(async () => "/should-not-happen")
    const selectTask = vi.fn()
    const reportError = vi.fn()
    const remote: Task = { ...task("remote-1", ""), origin: { machineId: "narwhal", hostLabel: "narwhal" } }

    const activated = await activateWorkspaceTask(
      { getTask: () => remote, ensureWorktree, selectTask, focusWorkspace: vi.fn(), reportError },
      "remote-1",
    )

    expect(activated).toBe(true)
    expect(ensureWorktree).not.toHaveBeenCalled()
    expect(reportError).not.toHaveBeenCalled()
    expect(selectTask).toHaveBeenCalledWith("remote-1")
  })

  test("still materializes a LOCAL task that has no worktree yet", async () => {
    const ensureWorktree = vi.fn(async () => "/worktrees/x")
    const local: Task = { ...task("local-1", ""), origin: { machineId: "local", hostLabel: "local" } }
    await activateWorkspaceTask(
      {
        getTask: () => local,
        ensureWorktree,
        selectTask: vi.fn(),
        focusWorkspace: vi.fn(),
        reportError: vi.fn(),
      },
      "local-1",
    )
    expect(ensureWorktree).toHaveBeenCalledWith("local-1")
  })

  test("materializes and focuses a newly created task before its snapshot renders", async () => {
    const ensureWorktree = vi.fn(async () => "/worktrees/new-task")
    const selectTask = vi.fn()
    const focusWorkspace = vi.fn()

    const activated = await activateWorkspaceTask(
      {
        getTask: () => undefined,
        ensureWorktree,
        selectTask,
        focusWorkspace,
        reportError: vi.fn(),
      },
      "new-task",
    )

    expect(activated).toBe(true)
    expect(ensureWorktree).toHaveBeenCalledWith("new-task")
    expect(selectTask).toHaveBeenCalledWith("new-task")
    expect(focusWorkspace).toHaveBeenCalledOnce()
  })

  test("does not change selection when worktree materialization fails", async () => {
    const error = new Error("git worktree add failed")
    const reportError = vi.fn()
    const selectTask = vi.fn()
    const focusWorkspace = vi.fn()

    const activated = await activateWorkspaceTask(
      {
        getTask: () => undefined,
        ensureWorktree: vi.fn(async () => {
          throw error
        }),
        selectTask,
        focusWorkspace,
        reportError,
      },
      "new-task",
    )

    expect(activated).toBe(false)
    expect(reportError).toHaveBeenCalledWith(error)
    expect(selectTask).not.toHaveBeenCalled()
    expect(focusWorkspace).not.toHaveBeenCalled()
  })

  test("keeps the local fast path for an already materialized task", async () => {
    const ensureWorktree = vi.fn(async () => "/worktrees/existing")
    const selectTask = vi.fn()
    const focusWorkspace = vi.fn()
    const existing = task("existing", "/worktrees/existing")

    const activated = await activateWorkspaceTask(
      {
        getTask: () => existing,
        ensureWorktree,
        selectTask,
        focusWorkspace,
        reportError: vi.fn(),
      },
      "existing",
    )

    expect(activated).toBe(true)
    expect(ensureWorktree).not.toHaveBeenCalled()
    expect(selectTask).toHaveBeenCalledWith("existing")
    expect(focusWorkspace).toHaveBeenCalledOnce()
  })

  test("refuses to activate a task whose background deletion was accepted", async () => {
    const deleting = {
      ...task("deleting", "/worktrees/deleting"),
      deletion: { phase: "queued" as const, force: false, requestedAt: "2026-07-15T00:00:00.000Z" },
    }
    const reportError = vi.fn()
    const ensureWorktree = vi.fn(async () => "/worktrees/deleting")
    const selectTask = vi.fn()

    await expect(
      activateWorkspaceTask(
        {
          getTask: () => deleting,
          ensureWorktree,
          selectTask,
          focusWorkspace: vi.fn(),
          reportError,
        },
        deleting.id,
      ),
    ).resolves.toBe(false)
    expect(reportError).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining("TASK_DELETING") }),
    )
    expect(ensureWorktree).not.toHaveBeenCalled()
    expect(selectTask).not.toHaveBeenCalled()
  })

  test("a superseded activation resolves without stealing selection or focus", async () => {
    const selectTask = vi.fn()
    const focusWorkspace = vi.fn()
    let releaseSlowWorktree: (() => void) | undefined
    const slow = activateWorkspaceTask(
      {
        getTask: () => undefined,
        ensureWorktree: () =>
          new Promise((resolve) => {
            releaseSlowWorktree = () => resolve("/worktrees/slow")
          }),
        selectTask,
        focusWorkspace,
        reportError: vi.fn(),
        isCurrent: () => false,
      },
      "slow-task",
    )

    const fast = await activateWorkspaceTask(
      {
        getTask: (id) => task(id, "/worktrees/fast"),
        ensureWorktree: vi.fn(async () => "/worktrees/fast"),
        selectTask,
        focusWorkspace,
        reportError: vi.fn(),
        isCurrent: () => true,
      },
      "fast-task",
    )
    releaseSlowWorktree?.()

    expect(fast).toBe(true)
    expect(await slow).toBe(false)
    expect(selectTask).toHaveBeenCalledTimes(1)
    expect(selectTask).toHaveBeenCalledWith("fast-task")
    expect(focusWorkspace).toHaveBeenCalledTimes(1)
  })

  test("selection restore prefers active → persisted lastActive → most recently updated", () => {
    const active = task("active", "/worktrees/active")
    const deleting = {
      ...task("deleting", "/worktrees/deleting"),
      deletion: { phase: "queued" as const, force: false, requestedAt: "2026-07-15T00:00:00.000Z" },
    }
    const stale = { ...task("stale", "/worktrees/stale"), updatedAt: "2026-01-01T00:00:00.000Z" }
    const recent = { ...task("recent", "/worktrees/recent"), updatedAt: "2026-07-01T00:00:00.000Z" }

    expect(firstSelectableTask([deleting, active, recent], "active")).toBe(active)
    expect(firstSelectableTask([stale, active, recent], null, "active")).toBe(active)
    expect(firstSelectableTask([stale, active, recent], "missing", "active")).toBe(active)
    expect(firstSelectableTask([deleting, stale, recent], null, "deleting")).toBe(recent)
    expect(firstSelectableTask([stale, recent], null)).toBe(recent)
    expect(firstSelectableTask([deleting], null)).toBeUndefined()
    expect(firstSelectableTask([], null)).toBeUndefined()
  })

  test("a routine's standing session never wins the recency fallback", () => {
    const mine = { ...task("mine", "/worktrees/mine"), updatedAt: "2026-07-01T00:00:00.000Z" }
    const routine = {
      ...task("nightly", "/worktrees/nightly"),
      updatedAt: "2026-07-02T03:00:00.000Z",
      routine: { automationId: "auto-1" },
    }

    expect(firstSelectableTask([mine, routine], null)).toBe(mine)
    expect(firstSelectableTask([mine, routine], "nightly")).toBe(routine)
    expect(firstSelectableTask([mine, routine], null, "nightly")).toBe(routine)
    expect(firstSelectableTask([routine], null)).toBe(routine)
  })
})

describe("activation failures map onto user-visible copy", () => {
  const translate = (key: string, vars?: Record<string, string>) => (vars ? `${key}|${JSON.stringify(vars)}` : key)

  test("a mid-delete task says so instead of reporting a worktree failure", () => {
    expect(activationErrorMessage(new TaskDeletingError("t1"), translate)).toBe("tasks.toast.worktreeErrorDeleting")
  })

  test("the daemon's plain-Error rebuild of the same refusal still maps to the deleting copy", () => {
    const overWire = new Error("TASK_DELETING: task t1 is being deleted")
    expect(activationErrorMessage(overWire, translate)).toBe("tasks.toast.worktreeErrorDeleting")
  })

  test("a non-git project gets the actionable `git init` copy", () => {
    const err = new Error("fatal: not a git repository (or any of the parent directories): .git")
    expect(activationErrorMessage(err, translate)).toBe("tasks.toast.worktreeErrorNotGit")
  })

  test("a full disk asks for space and another try, not git's words", () => {
    const err = new Error("git worktree add /w exited with code 128: fatal: write error: No space left on device")
    expect(activationErrorMessage(err, translate)).toBe("tasks.toast.noDiskSpace")
  })

  test("any other failure carries the underlying reason through", () => {
    const message = activationErrorMessage(new Error("worktree is locked"), translate)
    expect(message).toContain("tasks.toast.worktreeErrorGeneric")
    expect(message).toContain("worktree is locked")
  })

  test("the worktree manager's throw-site prefix never reaches the toast", () => {
    const raw = "create(): /w/slug exists but is not a registered git worktree"
    const message = activationErrorMessage(new Error(raw), translate)
    expect(message).toContain("tasks.toast.worktreeErrorGeneric")
    expect(message).not.toContain("create()")
    expect(message).toContain("exists but is not a registered git worktree")
  })
})
