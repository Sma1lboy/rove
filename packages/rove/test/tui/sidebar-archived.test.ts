import type { ToastOptions } from "@sma1lboy/rove-core/lib/pure/notify-state.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { describe, expect, test, vi } from "vitest"
import { archiveTaskAction } from "../../src/tui-react/workspace/actions/archive-task-action"
import { buildSidebarGroups } from "../../src/tui/panes/sidebar/project-groups"
import { treeMenuItems } from "../../src/tui/panes/sidebar/tree-menu"

function task(id: string, over: Partial<Task> = {}): Task {
  return {
    id: toTaskId(id),
    title: id,
    repo: "/repos/rove",
    branch: `feat/${id}`,
    worktreePath: `/wt/${id}`,
    kind: "task",
    status: "in_progress",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    ...over,
  }
}

const checkout = (id: string, repo: string) => task(id, { kind: "dir", repo, branch: "", worktreePath: repo })
const tabs = (entries: Record<string, number>) => new Map(Object.entries(entries).map(([id, n]) => [id, { length: n }]))

describe("archived tasks leave the projects", () => {
  test("a worktree-only checkout is never a sidebar row, with or without a parent", () => {
    const result = buildSidebarGroups({
      tasks: [
        checkout("m", "/repos/rove"),
        task("parent"),
        task("checkout", { worktreeOnly: true, parentTaskId: toTaskId("parent") }),
        task("orphan", { worktreeOnly: true }),
      ],
      tabsByTask: new Map(),
    })
    expect(result.map((g) => g.tasks.map((t) => t.id))).toEqual([["m", "parent"]])
  })

  test("an archived row is in no group; its live siblings stay", () => {
    const result = buildSidebarGroups({
      tasks: [checkout("m", "/repos/rove"), task("live"), task("gone", { archived: true })],
      tabsByTask: new Map(),
    })
    expect(result.map((g) => g.tasks.map((t) => t.id))).toEqual([["m", "live"]])
  })

  test("a project whose only other rows are archived folds like an idle project", () => {
    const tasks = [checkout("m", "/repos/api"), task("gone", { repo: "/repos/api", archived: true })]
    expect(buildSidebarGroups({ tasks, tabsByTask: tabs({ m: 0 }) })).toEqual([])
    expect(buildSidebarGroups({ tasks, tabsByTask: new Map() })).toHaveLength(1)
  })
})

describe("the row menu", () => {
  const actions = (over: Partial<Task>) =>
    treeMenuItems({ kind: "worktree", id: "a", task: task("a", over), depth: 1 }).filter(
      (item) => item.action === "archive",
    )

  test("offers Archive on every session and Unarchive on an archived one", () => {
    expect(actions({}).map((item) => item.labelKey)).toEqual(["tasks.menu.archive"])
    expect(actions({ archived: true }).map((item) => item.labelKey)).toEqual(["tasks.menu.unarchive"])
  })

  test("archive is not toned as danger: it removes nothing", () => {
    expect(actions({})[0]?.danger).toBeUndefined()
  })
})

describe("archiveTaskAction", () => {
  function harness(archiveTask: (id: string, archived: boolean, force?: boolean) => Promise<object>, confirm = true) {
    const info: string[] = []
    const infoOpts: (ToastOptions | undefined)[] = []
    const errors: string[] = []
    const asked: string[] = []
    const unarchived: string[] = []
    const deps = {
      orchestrator: { archiveTask },
      confirmBusy: async (title: string) => {
        asked.push(title)
        return confirm
      },
      notifyInfo: (m: string, opts?: ToastOptions) => {
        info.push(m)
        infoOpts.push(opts)
      },
      notifyError: (m: string) => void errors.push(m),
      onUnarchived: (id: string) => void unarchived.push(id),
      t: (key: string, params?: Record<string, string | number>) => (params ? `${key} ${JSON.stringify(params)}` : key),
    }
    return { deps, info, infoOpts, errors, asked, unarchived }
  }
  const busy = () => {
    throw new Error("TASK_BUSY: an engine is still working or waiting on you in a")
  }

  test("archives an unarchived task and restores an archived one", async () => {
    const calls: unknown[] = []
    const h = harness(async (...args) => {
      calls.push(args)
      return { changed: ["a"] }
    })
    expect(await archiveTaskAction(h.deps, { id: toTaskId("a"), title: "Fix" })).toBe(true)
    expect(await archiveTaskAction(h.deps, { id: toTaskId("a"), title: "Fix", archived: true })).toBe(true)
    expect(calls).toEqual([
      ["a", true, false, false],
      ["a", false, false, false],
    ])
    expect(h.info).toEqual(['tasks.archive.done {"title":"Fix"}', 'tasks.archive.restored {"title":"Fix"}'])
  })

  test("the archive toast offers an Undo action that unarchives and notifies", async () => {
    const calls: unknown[] = []
    const h = harness(async (...args) => {
      calls.push(args)
      return { changed: ["a"] }
    })
    expect(await archiveTaskAction(h.deps, { id: toTaskId("a"), title: "Fix" })).toBe(true)
    const action = h.infoOpts[0]?.action
    expect(action?.label).toBe("tasks.archive.undo")
    action?.onPress()
    await Promise.resolve()
    await Promise.resolve()
    expect(calls).toEqual([
      ["a", true, false, false],
      ["a", false, false, false, { changed: ["a"] }],
    ])
    expect(h.unarchived).toEqual(["a"])
    expect(h.info).toEqual(['tasks.archive.done {"title":"Fix"}', 'tasks.archive.restored {"title":"Fix"}'])
  })

  test("a busy refusal asks once, and Archive anyway retries with force", async () => {
    const archive = vi
      .fn<(id: string, archived: boolean, force?: boolean) => Promise<object>>()
      .mockImplementationOnce(async () => busy())
      .mockResolvedValue({})
    const h = harness(archive)
    expect(await archiveTaskAction(h.deps, { id: toTaskId("a"), title: "Fix" })).toBe(true)
    expect(h.asked).toEqual(["Fix"])
    expect(archive.mock.calls).toEqual([
      ["a", true, false, false],
      ["a", true, true, false],
    ])
    expect(h.errors).toEqual([])
  })

  test("a session that owns a sandbox is archived only after the owner agrees to close it", async () => {
    const calls: unknown[] = []
    const h = harness(async (...args) => {
      calls.push(args)
      return { changed: ["a"] }
    })
    const asked: string[] = []
    const deps = (agree: boolean) => ({
      ...h.deps,
      ownedSandbox: () => "box-1",
      confirmSandbox: async (title: string, machine: string) => {
        asked.push(`${title} ${machine}`)
        return agree
      },
    })
    expect(await archiveTaskAction(deps(false), { id: toTaskId("a"), title: "Fix" })).toBe(false)
    expect(calls).toEqual([])
    expect(await archiveTaskAction(deps(true), { id: toTaskId("a"), title: "Fix" })).toBe(true)
    expect(await archiveTaskAction(deps(false), { id: toTaskId("a"), title: "Fix", archived: true })).toBe(true)
    expect(asked).toEqual(["Fix box-1", "Fix box-1"])
  })

  test("a conversation that can't reopen is named before anything stops, and a failed check doesn't block", async () => {
    const calls: unknown[] = []
    const h = harness(async (...args) => {
      calls.push(args)
      return { changed: ["a"] }
    })
    const asked: unknown[] = []
    const deps = (agree: boolean) => ({
      ...h.deps,
      tasks: () => [{ id: toTaskId("kid"), title: "Kid", parentTaskId: toTaskId("a") }],
      preflight: async () => [
        { taskId: "a", live: 1 },
        { taskId: "kid", live: 1, lost: true as const },
      ],
      confirmLost: async (title: string, lost: readonly string[]) => {
        asked.push([title, lost])
        return agree
      },
    })
    const row = { id: toTaskId("a"), title: "Fix" }
    expect(await archiveTaskAction(deps(false), row)).toBe(false)
    expect(calls).toEqual([])
    expect(await archiveTaskAction(deps(true), row)).toBe(true)
    expect(asked).toEqual([
      ["Fix", ["Kid"]],
      ["Fix", ["Kid"]],
    ])
    expect(await archiveTaskAction({ ...deps(false), pickChildren: async () => "promote" as const }, row)).toBe(true)
    const old = async () => {
      throw new Error("unknown request: task.archivePreflight")
    }
    expect(await archiveTaskAction({ ...deps(false), preflight: old }, row)).toBe(true)
    expect(asked).toHaveLength(2)
  })

  test("declining leaves the task as it was, with no toast", async () => {
    const calls: unknown[] = []
    const h = harness(async (...args) => {
      calls.push(args)
      return busy()
    }, false)
    expect(await archiveTaskAction(h.deps, { id: toTaskId("a"), title: "Fix" })).toBe(false)
    expect(calls).toHaveLength(1)
    expect([...h.info, ...h.errors]).toEqual([])
  })

  test("any other failure is an error naming the daemon's reason", async () => {
    const h = harness(async () => {
      throw new Error("task not found: m")
    })
    expect(await archiveTaskAction(h.deps, { id: toTaskId("m"), title: "rove" })).toBe(false)
    expect(h.asked).toEqual([])
    expect(h.errors).toEqual(['tasks.archive.failed {"error":"task not found: m"}'])
  })
})

test("archiving a task with children asks, and promote archives it alone", async () => {
  const calls: unknown[] = []
  const deps = {
    orchestrator: {
      archiveTask: async (...args: unknown[]) => {
        calls.push(args)
        return {}
      },
    },
    confirmBusy: async () => true,
    pickChildren: async () => "promote" as const,
    tasks: () => [{ parentTaskId: toTaskId("a") }],
    notifyInfo: () => {},
    notifyError: () => {},
    t: (key: string) => key,
  }
  expect(await archiveTaskAction(deps, { id: toTaskId("a"), title: "Fix" })).toBe(true)
  expect(calls).toEqual([["a", true, false, true]])
})
