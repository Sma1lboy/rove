import {
  hostedTaskKeys,
  killHostedSessions,
  openHostedSessionHost,
} from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { listMachines } from "@sma1lboy/rove-core/machines/registry.ts"
import { DIRTY_WORKTREE_CODE } from "@sma1lboy/rove-core/orchestrator/errors.ts"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

vi.mock("@sma1lboy/rove-core/engine/session/hosted-session.ts", () => ({
  openHostedSessionHost: vi.fn(),
  listHostedSessions: vi.fn(async () => []),
  hostedTaskKeys: vi.fn((_sessions: unknown, taskId: string) => [`${taskId}::tab-1`]),
  killHostedSessions: vi.fn(async () => {}),
}))

vi.mock("@sma1lboy/rove-core/machines/registry.ts", async (original) => ({
  ...(await original<typeof import("@sma1lboy/rove-core/machines/registry.ts")>()),
  listMachines: vi.fn(() => []),
}))

import type { RoveOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { type TaskActionContext, deleteTaskFlow, forgetProjectFlow } from "../../src/tui/lib/task-actions"

function makeTask(overrides: Omit<Partial<Task>, "id"> & { id: string }): Task {
  return {
    title: overrides.id,
    repo: "/repo",
    branch: `rove/${overrides.id}`,
    worktreePath: `/wt/${overrides.id}`,
    status: "todo",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  } as Task
}

type OrchMock = {
  deleteTask: ReturnType<typeof vi.fn>
  setActiveTask: ReturnType<typeof vi.fn>
  forgetProject: ReturnType<typeof vi.fn>
  setTitle: ReturnType<typeof vi.fn>
  setBranch: ReturnType<typeof vi.fn>
  setVendor: ReturnType<typeof vi.fn>
}

function makeOrch(overrides: Partial<OrchMock> = {}): OrchMock {
  return {
    deleteTask: vi.fn(async () => {}),
    setActiveTask: vi.fn(async () => {}),
    forgetProject: vi.fn(async () => {}),
    setTitle: vi.fn(async () => {}),
    setBranch: vi.fn(async () => {}),
    setVendor: vi.fn(async () => {}),
    ...overrides,
  }
}

function makeCtx(opts: {
  tasks: readonly Task[]
  orch: OrchMock | null
  confirms?: readonly boolean[]
  updateActiveTask?: boolean
  promptTextResult?: string | undefined
  deleteBranchOnDelete?: boolean
  childChoice?: "promote" | "cascade" | "dismiss"
}): {
  ctx: TaskActionContext
  confirm: ReturnType<typeof vi.fn>
  promptText: ReturnType<typeof vi.fn>
  notifyError: ReturnType<typeof vi.fn>
  notifyInfo: ReturnType<typeof vi.fn>
  onTaskDeleted: ReturnType<typeof vi.fn>
  reload: ReturnType<typeof vi.fn>
  pickChildren: ReturnType<typeof vi.fn>
} {
  const answers = [...(opts.confirms ?? [true])]
  const confirm = vi.fn(async () => answers.shift() ?? false)
  const promptText = vi.fn(async () => opts.promptTextResult)
  const notifyError = vi.fn()
  const notifyInfo = vi.fn()
  const onTaskDeleted = vi.fn()
  const reload = vi.fn(async () => {})
  const pickChildren = vi.fn(async () => (opts.childChoice === "dismiss" ? undefined : opts.childChoice))
  const ctx: TaskActionContext = {
    orch: opts.orch as unknown as RoveOrchestrator | null,
    tasks: () => opts.tasks,
    confirm,
    promptText,
    logger: { error: vi.fn() },
    logPrefix: "[test]",
    notifyError,
    notifyInfo,
    reload,
    updateActiveTask: opts.updateActiveTask,
    onTaskDeleted,
    ...(opts.childChoice === undefined ? {} : { pickChildren }),
    ...(opts.deleteBranchOnDelete === undefined
      ? {}
      : { deleteBranchOnDelete: () => opts.deleteBranchOnDelete === true }),
  }
  return { ctx, confirm, promptText, notifyError, notifyInfo, onTaskDeleted, reload, pickChildren }
}

beforeEach(() => {
  vi.mocked(killHostedSessions).mockClear()
  vi.mocked(hostedTaskKeys).mockClear()
  vi.mocked(openHostedSessionHost).mockResolvedValue({
    rpc: { request: vi.fn() },
    close: vi.fn(),
  })
})

describe("deleteTaskFlow — dirty-worktree branch", () => {
  test("re-prompts on DIRTY_WORKTREE and force-deletes after explicit confirm", async () => {
    const tasks = [makeTask({ id: "t1", title: "dirty" }), makeTask({ id: "t2" })]
    const orch = makeOrch({
      deleteTask: vi
        .fn()
        .mockRejectedValueOnce(new Error(`${DIRTY_WORKTREE_CODE}: task t1 worktree has uncommitted changes: src/a.ts`))
        .mockResolvedValue(undefined),
    })
    const { ctx, confirm, onTaskDeleted, reload } = makeCtx({ tasks, orch, confirms: [true, true] })

    await deleteTaskFlow(ctx, "t1")

    expect(confirm).toHaveBeenCalledTimes(2)
    expect(confirm.mock.calls[1]?.[0]).toMatchObject({
      title: `"dirty" has uncommitted changes`,
      confirmLabel: "force remove",
    })
    expect(confirm.mock.calls[1]?.[0].body).toContain("Refused because: worktree has uncommitted changes: src/a.ts")
    expect(orch.deleteTask).toHaveBeenNthCalledWith(1, "t1")
    expect(orch.deleteTask).toHaveBeenNthCalledWith(2, "t1", { force: true })
    expect(killHostedSessions).toHaveBeenCalledWith(expect.anything(), ["t1::tab-1"])
    expect(reload).toHaveBeenCalledTimes(1)
    expect(onTaskDeleted).toHaveBeenCalledWith("t1")
  })

  test("declined force-delete leaves everything in place", async () => {
    const tasks = [makeTask({ id: "t1" })]
    const orch = makeOrch({
      deleteTask: vi.fn(async () => {
        throw new Error(`refused: ${DIRTY_WORKTREE_CODE}`)
      }),
    })
    const { ctx, onTaskDeleted } = makeCtx({ tasks, orch, confirms: [true, false] })

    await deleteTaskFlow(ctx, "t1")

    expect(orch.deleteTask).toHaveBeenCalledTimes(1)
    expect(killHostedSessions).not.toHaveBeenCalled()
    expect(onTaskDeleted).not.toHaveBeenCalled()
  })

  test("non-dirty failure surfaces a toast and skips teardown", async () => {
    const tasks = [makeTask({ id: "t1" })]
    const orch = makeOrch({
      deleteTask: vi.fn(async () => {
        throw new Error("daemon exploded")
      }),
    })
    const { ctx, confirm, notifyError, onTaskDeleted } = makeCtx({ tasks, orch, confirms: [true] })

    await deleteTaskFlow(ctx, "t1")

    expect(confirm).toHaveBeenCalledTimes(1)
    expect(notifyError).toHaveBeenCalledWith('Couldn\'t delete "t1": daemon exploded')
    expect(killHostedSessions).not.toHaveBeenCalled()
    expect(onTaskDeleted).not.toHaveBeenCalled()
  })

  test("clears the active task before stopping the deleted task's hosted engine", async () => {
    const tasks = [makeTask({ id: "t1" }), makeTask({ id: "t2" })]
    const orch = makeOrch()
    const { ctx } = makeCtx({ tasks, orch, confirms: [true], updateActiveTask: true })

    await deleteTaskFlow(ctx, "t1")

    expect(orch.setActiveTask).toHaveBeenCalledWith(null)
    expect(killHostedSessions).toHaveBeenCalledWith(expect.anything(), ["t1::tab-1"])
  })
})

test("deleting a session says how many of its checkpoints another one did not get", async () => {
  const checkpointsLeft = [
    { taskId: "t1", to: "t2", count: 3 },
    { taskId: "t1", to: "t2", count: null },
  ]
  const orch = makeOrch({ deleteTask: vi.fn(async () => ({ checkpointsLeft })) })
  const { ctx, notifyError, onTaskDeleted } = makeCtx({ tasks: [makeTask({ id: "t1" }), makeTask({ id: "t2" })], orch })
  await deleteTaskFlow(ctx, "t1")
  expect(notifyError.mock.calls).toEqual([
    ['3 checkpoints of "t1" did not move to "t2", so it cannot go back to them.'],
    ['Some checkpoints of "t1" may not have moved to "t2", so it cannot go back to them.'],
  ])
  expect(onTaskDeleted).toHaveBeenCalledWith("t1")
})

describe("deleteTaskFlow — a session on another computer", () => {
  const on = (id: string, machine: string) =>
    makeTask({ id, kind: "dir", workspace: { backend: "remote", machine } } as Partial<Task> & { id: string })
  const bodyFor = async (tasks: readonly Task[]) => {
    const { ctx, confirm } = makeCtx({ tasks, orch: makeOrch(), confirms: [false] })
    await deleteTaskFlow(ctx, "t1")
    return confirm.mock.calls[0]?.[0].body as string
  }

  afterEach(() => vi.mocked(listMachines).mockReturnValue([]))

  test("says what happens to the sandbox and the folder in it", async () => {
    const sandbox = (owner?: string) =>
      vi
        .mocked(listMachines)
        .mockReturnValue([
          { alias: "box", sandbox: { provider: "e2b", id: "i", ...(owner ? { owner } : {}) } },
        ] as never)

    sandbox()
    expect(await bodyFor([on("t1", "box")])).toContain("last session in the sandbox box")
    expect(await bodyFor([on("t1", "box"), on("t2", "box")])).toContain("The sandbox stays open")
    sandbox("t1")
    expect(await bodyFor([on("t1", "box"), on("t2", "box")])).toContain("box belongs to this session")
    sandbox("t2")
    expect(await bodyFor([on("t1", "box")])).toContain("The sandbox stays open")
    vi.mocked(listMachines).mockReturnValue([])
    expect(await bodyFor([on("t1", "desk")])).toContain("removes its worktree folder on desk")
  })
})

describe("deleteTaskFlow — worktree.deleteBranch opt-in", () => {
  test("asks the daemon to delete the branch and says so in the confirm", async () => {
    const tasks = [makeTask({ id: "t1" })]
    const orch = makeOrch()
    const { ctx, confirm } = makeCtx({ tasks, orch, confirms: [true], deleteBranchOnDelete: true })

    await deleteTaskFlow(ctx, "t1")

    expect(confirm.mock.calls[0]?.[0].body).toContain("its git branch if it is merged")
    expect(orch.deleteTask).toHaveBeenCalledWith("t1", { deleteBranch: true })
  })

  test("a forced retry of a dirty worktree keeps the branch", async () => {
    const tasks = [makeTask({ id: "t1" })]
    const orch = makeOrch({
      deleteTask: vi
        .fn()
        .mockRejectedValueOnce(new Error(`${DIRTY_WORKTREE_CODE}: task t1 worktree has uncommitted changes: a.ts`))
        .mockResolvedValue(undefined),
    })
    const { ctx } = makeCtx({ tasks, orch, confirms: [true, true], deleteBranchOnDelete: true })

    await deleteTaskFlow(ctx, "t1")

    expect(orch.deleteTask).toHaveBeenNthCalledWith(2, "t1", { force: true })
  })

  test("a directory task has no branch to delete", async () => {
    const tasks = [makeTask({ id: "d1", kind: "dir" })]
    const orch = makeOrch()
    const { ctx } = makeCtx({ tasks, orch, confirms: [true], deleteBranchOnDelete: true })

    await deleteTaskFlow(ctx, "d1")

    expect(orch.deleteTask).toHaveBeenCalledWith("d1")
  })
})

describe("deleteTaskFlow — child tasks", () => {
  const family = () => [
    makeTask({ id: "p" }),
    makeTask({ id: "c", parentTaskId: "p" as Task["parentTaskId"] }),
    makeTask({ id: "g", parentTaskId: "c" as Task["parentTaskId"] }),
    makeTask({ id: "other" }),
  ]

  test("a task without children never opens the extra dialog", async () => {
    const { ctx, pickChildren } = makeCtx({
      tasks: family(),
      orch: makeOrch(),
      confirms: [true],
      childChoice: "cascade",
    })
    await deleteTaskFlow(ctx, "other")
    expect(pickChildren).not.toHaveBeenCalled()
  })

  test("promoting keeps the children: a plain delete, only the named task torn down", async () => {
    const orch = makeOrch()
    const { ctx, confirm, pickChildren, onTaskDeleted } = makeCtx({
      tasks: family(),
      orch,
      confirms: [true],
      childChoice: "promote",
    })
    await deleteTaskFlow(ctx, "p")
    expect(pickChildren.mock.calls[0]?.[0]).toMatchObject({ title: '"p" has 1 child sessions' })
    expect(confirm).not.toHaveBeenCalled()
    expect(orch.deleteTask).toHaveBeenCalledWith("p")
    expect(killHostedSessions).toHaveBeenCalledTimes(1)
    expect(onTaskDeleted.mock.calls.map((call) => call[0])).toEqual(["p"])
  })

  test("deleting with children cascades, and every removed task is torn down deepest first", async () => {
    const orch = makeOrch({ deleteTask: vi.fn(async () => ({ deleted: ["g", "c", "p"] })) })
    const { ctx, onTaskDeleted } = makeCtx({ tasks: family(), orch, confirms: [true], childChoice: "cascade" })
    await deleteTaskFlow(ctx, "p")
    expect(orch.deleteTask).toHaveBeenCalledWith("p", { cascade: true })
    expect(vi.mocked(killHostedSessions).mock.calls.map((call) => call[1])).toEqual([
      ["g::tab-1"],
      ["c::tab-1"],
      ["p::tab-1"],
    ])
    expect(onTaskDeleted.mock.calls.map((call) => call[0])).toEqual(["g", "c", "p"])
  })

  test("an older daemon ignores the cascade: only the task it deleted is torn down", async () => {
    const orch = makeOrch()
    const { ctx, onTaskDeleted } = makeCtx({ tasks: family(), orch, confirms: [true], childChoice: "cascade" })
    await deleteTaskFlow(ctx, "p")
    expect(vi.mocked(killHostedSessions).mock.calls.map((call) => call[1])).toEqual([["p::tab-1"]])
    expect(onTaskDeleted.mock.calls.map((call) => call[0])).toEqual(["p"])
  })

  test("the daemon's teardown scope decides which PTYs are spared", async () => {
    const scope = { spare: ["p::tab-3"], also: [] }
    const orch = makeOrch({ deleteTask: vi.fn(async () => ({ deleted: ["p"], teardown: { p: scope } })) })
    const { ctx } = makeCtx({ tasks: family(), orch, confirms: [true], childChoice: "promote" })
    await deleteTaskFlow(ctx, "p")
    expect(vi.mocked(hostedTaskKeys).mock.calls[0]?.[2]).toEqual(scope)
  })

  test("dismissing the extra dialog abandons the delete", async () => {
    const orch = makeOrch()
    const { ctx, onTaskDeleted } = makeCtx({ tasks: family(), orch, confirms: [true], childChoice: "dismiss" })
    await deleteTaskFlow(ctx, "p")
    expect(orch.deleteTask).not.toHaveBeenCalled()
    expect(onTaskDeleted).not.toHaveBeenCalled()
  })

  test("a forced retry of a dirty worktree keeps the cascade", async () => {
    const orch = makeOrch({
      deleteTask: vi
        .fn()
        .mockRejectedValueOnce(new Error(`${DIRTY_WORKTREE_CODE}: task p worktree has uncommitted changes: a.ts`))
        .mockResolvedValue(undefined),
    })
    const { ctx } = makeCtx({ tasks: family(), orch, confirms: [true, true], childChoice: "cascade" })
    await deleteTaskFlow(ctx, "p")
    expect(orch.deleteTask).toHaveBeenNthCalledWith(2, "p", { force: true, cascade: true })
  })
})

describe("forgetProjectFlow", () => {
  test("forgets the project, no worktree teardown", async () => {
    const orch = makeOrch()
    const { ctx, confirm, reload } = makeCtx({ tasks: [], orch, confirms: [true] })

    await forgetProjectFlow(ctx, "/repos/alpha")

    expect(confirm.mock.calls[0]?.[0]).toMatchObject({ title: `Remove workspace "alpha"?`, confirmLabel: "remove" })
    expect(orch.forgetProject).toHaveBeenCalledWith("/repos/alpha")
    expect(orch.deleteTask).not.toHaveBeenCalled()
    expect(killHostedSessions).not.toHaveBeenCalled()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  test("declined confirm leaves the project in place", async () => {
    const orch = makeOrch()
    const { ctx } = makeCtx({ tasks: [], orch, confirms: [false] })

    await forgetProjectFlow(ctx, "/repos/alpha")

    expect(orch.forgetProject).not.toHaveBeenCalled()
  })

  test("forget failure surfaces a toast and skips reload", async () => {
    const orch = makeOrch({
      forgetProject: vi.fn(async () => {
        throw new Error("daemon exploded")
      }),
    })
    const { ctx, notifyError, reload } = makeCtx({ tasks: [], orch, confirms: [true] })

    await forgetProjectFlow(ctx, "/repos/alpha")

    expect(notifyError).toHaveBeenCalledWith("Couldn't remove the workspace: daemon exploded")
    expect(reload).not.toHaveBeenCalled()
  })
})

describe("deleteTaskFlow — misc guards", () => {
  test("unknown taskId is a no-op", async () => {
    const tasks = [makeTask({ id: "t1" })]
    const orch = makeOrch()
    const { ctx, confirm } = makeCtx({ tasks, orch, confirms: [true] })

    await deleteTaskFlow(ctx, "nope")

    expect(confirm).not.toHaveBeenCalled()
    expect(orch.deleteTask).not.toHaveBeenCalled()
  })

  test("no daemon (orch null) is a no-op", async () => {
    const tasks = [makeTask({ id: "t1" })]
    const { ctx, confirm } = makeCtx({ tasks, orch: null })

    await deleteTaskFlow(ctx, "t1")

    expect(confirm).not.toHaveBeenCalled()
  })
})
