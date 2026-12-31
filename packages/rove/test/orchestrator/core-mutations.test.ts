import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Orchestrator } from "@sma1lboy/rove-core/orchestrator/core.ts"
import {
  DirtyWorktreeError,
  IllegalTransitionError,
  WorktreeRemoveFailedError,
  dirtyRefusalReason,
} from "@sma1lboy/rove-core/orchestrator/errors.ts"
import { TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import type { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import type { TaskPRStatus } from "@sma1lboy/rove-core/types/task.ts"
import { SESSION_PR_CAP } from "@sma1lboy/rove-daemon/daemon/pr/session-prs.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

let home: string
let store: TaskIndexStore
let orch: Orchestrator
let fakeWorktrees: {
  pendingWork: ReturnType<typeof vi.fn>
  remove: ReturnType<typeof vi.fn>
}

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "rove-core-mutations-"))
  store = new TaskIndexStore({ homeDir: home })
  await store.load()
  fakeWorktrees = {
    pendingWork: vi.fn(async () => ({ dirty: [], ignored: [] })),
    remove: vi.fn(async () => {}),
  }
  orch = new Orchestrator({ store, worktrees: fakeWorktrees as unknown as GitWorktreeManager })
})

afterEach(async () => {
  orch.dispose()
  await rm(home, { recursive: true, force: true })
})

async function makeTask(overrides: { title?: string; worktreePath?: string; repo?: string } = {}) {
  const task = await orch.createTask({
    repo: overrides.repo ?? "/repo",
    title: overrides.title ?? "t",
    vendor: "claude",
  })
  if (overrides.worktreePath) {
    await store.update(task.id, { worktreePath: overrides.worktreePath })
  }
  return orch.getTask(task.id)!
}

describe("setVendor", () => {
  it("persists a vendor change and no-ops on the same vendor", async () => {
    const t = await makeTask()
    await orch.setVendor(t.id, "codex")
    expect(orch.getTask(t.id)?.vendor).toBe("codex")

    const before = orch.getTask(t.id)?.updatedAt
    await orch.setVendor(t.id, "codex")
    expect(orch.getTask(t.id)?.updatedAt).toBe(before)
  })

  it("leaves the recorded level alone when no effort is passed", async () => {
    const t = await makeTask()
    await orch.setVendor(t.id, "codex", "xhigh")
    expect(orch.getTask(t.id)?.modelEffort).toBe("xhigh")
    await orch.setVendor(t.id, "codex")
    expect(orch.getTask(t.id)?.modelEffort).toBe("xhigh")
  })

  it("persists an effort-only change even though the vendor is unchanged", async () => {
    const t = await makeTask()
    await orch.setVendor(t.id, "codex", "medium")
    await orch.setVendor(t.id, "codex", "high")
    expect(orch.getTask(t.id)?.modelEffort).toBe("high")
  })

  it("clears the level on an empty effort, and still no-ops when nothing changes", async () => {
    const t = await makeTask()
    await orch.setVendor(t.id, "codex", "high")
    await orch.setVendor(t.id, "codex", "")
    expect(orch.getTask(t.id)?.modelEffort).toBeUndefined()

    const before = orch.getTask(t.id)?.updatedAt
    await orch.setVendor(t.id, "codex", "")
    expect(orch.getTask(t.id)?.updatedAt).toBe(before)
  })

  it("model is the same tri-state: absent keeps, a string sets, empty clears", async () => {
    const t = await makeTask()
    await orch.setVendor(t.id, "claude", undefined, "opus")
    expect(orch.getTask(t.id)?.model).toBe("opus")
    await orch.setVendor(t.id, "claude")
    expect(orch.getTask(t.id)?.model).toBe("opus")
    await orch.setVendor(t.id, "claude", undefined, "")
    expect(orch.getTask(t.id)?.model).toBeUndefined()
  })

  it("drops the old engine's model and effort on a switch that doesn't re-pick them", async () => {
    const t = await makeTask()
    await orch.setVendor(t.id, "codex", "xhigh", "gpt-5-codex")
    await orch.setVendor(t.id, "claude")
    expect(orch.getTask(t.id)?.model).toBeUndefined()
    expect(orch.getTask(t.id)?.modelEffort).toBeUndefined()

    await orch.setVendor(t.id, "codex", undefined, "gpt-5-codex")
    expect(orch.getTask(t.id)?.model).toBe("gpt-5-codex")
  })
})

describe("setCommand", () => {
  it("drops the model and effort pins when the command changes engine", async () => {
    const t = await makeTask()
    await orch.setVendor(t.id, "codex", "xhigh", "gpt-5-codex")
    await orch.setCommand(t.id, "codex --search", "codex")
    expect(orch.getTask(t.id)?.model).toBe("gpt-5-codex")

    await orch.setCommand(t.id, "claude", "claude")
    expect(orch.getTask(t.id)).toMatchObject({ vendor: "claude", command: "claude" })
    expect(orch.getTask(t.id)?.model).toBeUndefined()
    expect(orch.getTask(t.id)?.modelEffort).toBeUndefined()
  })
})

describe("setPinned", () => {
  it("toggles when no explicit value is given", async () => {
    const t = await makeTask()
    await orch.setPinned(t.id)
    expect(orch.getTask(t.id)?.pinned).toBe(true)
    await orch.setPinned(t.id)
    expect(orch.getTask(t.id)?.pinned).toBe(false)
  })

  it("sets an explicit value", async () => {
    const t = await makeTask()
    await orch.setPinned(t.id, true)
    expect(orch.getTask(t.id)?.pinned).toBe(true)
  })
})

describe("setStatus", () => {
  it("refuses done ↔ error flip-flops in both directions", async () => {
    const t = await makeTask()
    await orch.setStatus(t.id, "done")
    await expect(orch.setStatus(t.id, "error")).rejects.toThrow(IllegalTransitionError)

    const u = await makeTask({ title: "u" })
    await orch.setStatus(u.id, "error")
    await expect(orch.setStatus(u.id, "done")).rejects.toThrow(IllegalTransitionError)
  })
})

describe("setPRStatus", () => {
  const pr: TaskPRStatus = { provider: "github", lifecycle: "open", checkState: "passing", number: 7 }

  it("sets, diffs (no redundant write), and clears with null", async () => {
    const t = await makeTask()
    await orch.setPRStatus(t.id, pr)
    expect(orch.getTask(t.id)?.prStatus).toMatchObject({ provider: "github", number: 7 })

    const before = orch.getTask(t.id)?.updatedAt
    await orch.setPRStatus(t.id, { ...pr })
    expect(orch.getTask(t.id)?.updatedAt).toBe(before)

    await orch.setPRStatus(t.id, null)
    expect(orch.getTask(t.id)?.prStatus).toBeUndefined()
  })
})

describe("session PRs", () => {
  const prUrl = (n: number) => `https://github.com/o/r/pull/${n}`

  it("dedupes by url ignoring case, keeping the first attachment's position, timestamp and spelling", async () => {
    const t = await makeTask()
    await orch.addSessionPr(t.id, prUrl(1))
    await orch.addSessionPr(t.id, prUrl(2))
    const first = orch.getTask(t.id)?.sessionPrs?.[0]
    await orch.addSessionPr(t.id, prUrl(1).replace("o/r", "O/R"))
    const prs = orch.getTask(t.id)?.sessionPrs
    expect(prs?.map((p) => p.url)).toEqual([prUrl(1), prUrl(2)])
    expect(prs?.[0]).toEqual(first)
  })

  it("drops the oldest entries past the cap", async () => {
    const t = await makeTask()
    for (let n = 1; n <= SESSION_PR_CAP + 3; n++) await orch.addSessionPr(t.id, prUrl(n))
    const urls = orch.getTask(t.id)?.sessionPrs?.map((p) => p.url)
    expect(urls).toHaveLength(SESSION_PR_CAP)
    expect(urls?.[0]).toBe(prUrl(4))
    expect(urls?.at(-1)).toBe(prUrl(SESSION_PR_CAP + 3))
  })

  it("records a status on the attached url only, diffing no-op rewrites; an unattached url or gone task is ignored", async () => {
    const t = await makeTask()
    const status: TaskPRStatus = { provider: "github", lifecycle: "merged", checkState: "passing", number: 1 }
    await orch.addSessionPr(t.id, prUrl(1))
    await orch.addSessionPr(t.id, prUrl(2))
    await orch.setSessionPrStatus(t.id, prUrl(1), status)
    const prs = orch.getTask(t.id)?.sessionPrs
    expect(prs?.[0]?.status).toMatchObject({ lifecycle: "merged", number: 1 })
    expect(prs?.[1]?.status).toBeUndefined()

    const before = orch.getTask(t.id)?.updatedAt
    await orch.setSessionPrStatus(t.id, prUrl(1), { ...status, lastCheckedAt: "2026-10-27T00:00:00.000Z" })
    await orch.setSessionPrStatus(t.id, prUrl(9), status)
    await orch.setSessionPrStatus("missing-task", prUrl(1), status)
    expect(orch.getTask(t.id)?.updatedAt).toBe(before)
  })
})

describe("setQuotaResume", () => {
  const schedule = { resumeAt: "2026-07-27T17:00:00.000Z", requestedAt: "2026-07-27T12:00:00.000Z" }

  it("arms, diffs on resumeAt (no redundant write), and clears with null", async () => {
    const t = await makeTask()
    await orch.setQuotaResume(t.id, schedule)
    expect(orch.getTask(t.id)?.quotaResume).toEqual(schedule)

    const before = orch.getTask(t.id)?.updatedAt
    await orch.setQuotaResume(t.id, { ...schedule, requestedAt: "2026-07-27T12:30:00.000Z" })
    expect(orch.getTask(t.id)?.updatedAt).toBe(before)

    await orch.setQuotaResume(t.id, null)
    expect(orch.getTask(t.id)?.quotaResume).toBeUndefined()
    await orch.setQuotaResume(t.id, null)
  })

  it("is dropped when the session is archived, so nothing starts it again", async () => {
    const t = await makeTask()
    await orch.setQuotaResume(t.id, schedule)
    await orch.setArchived(t.id, true)
    await orch.setArchived(t.id, false)
    expect(orch.getTask(t.id)?.quotaResume).toBeUndefined()
  })
})

describe("moveTask", () => {
  it("keeps Windows path aliases in the same reorder partition", async () => {
    const a = await makeTask({ title: "a" })
    const b = await makeTask({ title: "b" })
    await store.update(a.id, { repo: "C:\\repo" })
    await store.update(b.id, { repo: "C:/repo/" })
    await orch.moveTask(b.id, -1)
    expect(orch.listTasks().map((task) => task.title)).toEqual(["b", "a"])
  })
  it("moves a task within its partition and skips pinned siblings", async () => {
    await makeTask({ title: "a" })
    const b = await makeTask({ title: "b" })
    const c = await makeTask({ title: "c" })
    await orch.setPinned(b.id, true)

    await orch.moveTask(c.id, -1)
    const order = orch
      .listTasks()
      .filter((t) => !t.pinned)
      .map((t) => t.title)
    expect(order).toEqual(["c", "a"])
  })

  it("keeps a regular task inside its repo group, skipping other repos' tasks", async () => {
    await makeTask({ title: "a" })
    const other = await makeTask({ title: "other", repo: "/repo-b" })
    const b = await makeTask({ title: "b" })

    await orch.moveTask(b.id, -1)
    const titles = orch.listTasks().map((t) => t.title)
    expect(titles).toEqual(["b", "a", "other"])

    const before = orch.listTasks().map((t) => t.id)
    await orch.moveTask(b.id, -1)
    expect(orch.listTasks().map((t) => t.id)).toEqual(before)
    await orch.moveTask(other.id, -1)
    await orch.moveTask(other.id, 1)
    expect(orch.listTasks().map((t) => t.id)).toEqual(before)
  })
})

describe("moveTaskToTop", () => {
  it("keeps a regular task inside its repo group and pin partition", async () => {
    await makeTask({ title: "a" })
    await makeTask({ title: "other", repo: "/repo-b" })
    const pinned = await makeTask({ title: "pinned" })
    await orch.setPinned(pinned.id, true)
    const c = await makeTask({ title: "c" })

    await orch.moveTaskToTop(c.id)
    const titles = orch.listTasks().map((t) => t.title)
    expect(titles).toEqual(["c", "a", "other", "pinned"])
  })
})

describe("deleteTask — safety ladder", () => {
  it("silently no-ops for an unknown id", async () => {
    await expect(orch.deleteTask("nope")).resolves.toBeUndefined()
  })

  it("throws DirtyWorktreeError for a dirty worktree without force, keeping everything", async () => {
    const t = await makeTask({ worktreePath: "/wt/dirty" })
    fakeWorktrees.pendingWork.mockResolvedValue({ dirty: ["notes.md"], ignored: [] })

    await expect(orch.deleteTask(t.id)).rejects.toThrow(DirtyWorktreeError)
    expect(fakeWorktrees.remove).not.toHaveBeenCalled()
    expect(orch.getTask(t.id)).toBeDefined()
  })

  it("the dirty refusal names the changed files, collapsing past ten into a count", async () => {
    const t = await makeTask({ worktreePath: "/wt/dirty" })
    const paths = Array.from({ length: 12 }, (_, i) => `src/f${i}.ts`)
    fakeWorktrees.pendingWork.mockResolvedValue({ dirty: paths, ignored: [] })

    const err = await orch.deleteTask(t.id).catch((e: unknown) => e)
    expect(dirtyRefusalReason(err)).toBe(
      `task ${t.id} worktree has uncommitted or untracked changes: ${paths.slice(0, 10).join(", ")} (+2 more)`,
    )
  })

  it("force bypasses the dirty check and removes worktree + entry", async () => {
    const t = await makeTask({ worktreePath: "/wt/dirty" })
    fakeWorktrees.pendingWork.mockResolvedValue({ dirty: ["notes.md"], ignored: [] })

    await orch.deleteTask(t.id, { force: true })

    expect(fakeWorktrees.pendingWork).not.toHaveBeenCalled()
    expect(fakeWorktrees.remove).toHaveBeenCalledWith(
      "/wt/dirty",
      expect.objectContaining({ force: true, deleteBranch: false }),
    )
    expect(orch.getTask(t.id)).toBeUndefined()
  })

  it("a dirty-probe failure is treated as clean (remove decides on the missing dir)", async () => {
    const t = await makeTask({ worktreePath: "/wt/gone" })
    fakeWorktrees.pendingWork.mockRejectedValue(new Error("not a worktree"))

    await orch.deleteTask(t.id)

    expect(fakeWorktrees.remove).toHaveBeenCalledWith(
      "/wt/gone",
      expect.objectContaining({ force: false, deleteBranch: false }),
    )
    expect(orch.getTask(t.id)).toBeUndefined()
  })

  it("a failed worktree remove throws WorktreeRemoveFailedError and KEEPS the index entry", async () => {
    const t = await makeTask({ worktreePath: "/wt/locked" })
    fakeWorktrees.remove.mockRejectedValue(new Error("locked"))

    await expect(orch.deleteTask(t.id)).rejects.toThrow(WorktreeRemoveFailedError)
    expect(orch.getTask(t.id)).toBeDefined()
  })

  it("a lazily-created task (no worktree yet) skips git entirely", async () => {
    const t = await makeTask()
    await orch.deleteTask(t.id)
    expect(fakeWorktrees.pendingWork).not.toHaveBeenCalled()
    expect(fakeWorktrees.remove).not.toHaveBeenCalled()
    expect(orch.getTask(t.id)).toBeUndefined()
  })
})

describe("signals + subscription surface", () => {
  it("tasksSignal reflects store mutations; subscribeTasks fires on create", async () => {
    const seen: number[] = []
    const unsub = orch.subscribeTasks((snapshot) => {
      seen.push(snapshot.length)
    })
    await makeTask()
    expect(seen.at(-1)).toBe(1)
    expect(orch.tasksSignal()()).toHaveLength(1)
    unsub()
    await makeTask({ title: "second" })
    expect(seen.at(-1)).toBe(1)
  })

  it("createTask blanks a whitespace-only title to the placeholder and requires a repo", async () => {
    const t = await orch.createTask({ repo: "/repo", title: "   " })
    expect(t.title).toBe("(new task)")
    await expect(orch.createTask({ repo: "" })).rejects.toThrow(/repo is required/)
  })
})

describe("setGroup", () => {
  it("groups top-level sessions, refuses grouping a child session, and still allows ungrouping one", async () => {
    const parent = await makeTask({ title: "parent" })
    const child = await orch.createTask({ repo: "/repo", title: "child", vendor: "claude", parentTaskId: parent.id })

    await orch.setGroup(parent.id, { id: "g1", title: "Design" })
    expect(orch.getTask(parent.id)).toMatchObject({ groupId: "g1", groupTitle: "Design" })

    await expect(orch.setGroup(child.id, { id: "g2", title: "Sub" })).rejects.toThrow(
      /child sessions cannot be grouped/,
    )
    expect(orch.getTask(child.id)?.groupId).toBeUndefined()

    await store.update(child.id, { groupId: "legacy", groupTitle: "Legacy" })
    await orch.setGroup(child.id, null)
    expect(orch.getTask(child.id)?.groupId).toBeUndefined()
    expect(orch.getTask(child.id)?.groupTitle).toBeUndefined()
  })

  it("reparenting clears a manual group while keeping a parallel round's groupId", async () => {
    const parent = await makeTask({ title: "parent" })
    const manual = await makeTask({ title: "manual" })
    await orch.setGroup(manual.id, { id: "g-manual", title: "Manual" })
    const fanout = await orch.createTask({ repo: "/repo", title: "attempt", vendor: "claude", groupId: "g-round" })

    await orch.setParent(manual.id, parent.id)
    expect(orch.getTask(manual.id)?.parentTaskId).toBe(parent.id)
    expect(orch.getTask(manual.id)?.groupId).toBeUndefined()
    expect(orch.getTask(manual.id)?.groupTitle).toBeUndefined()

    await orch.setParent(fanout.id, parent.id)
    expect(orch.getTask(fanout.id)?.parentTaskId).toBe(parent.id)
    expect(orch.getTask(fanout.id)?.groupId).toBe("g-round")
  })
})
