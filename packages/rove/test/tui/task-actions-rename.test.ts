import { describe, expect, test, vi } from "vitest"

vi.mock("@sma1lboy/rove-core/engine/routing/account-detect.ts", () => ({
  availableEngineIds: vi.fn(async () => ["claude", "codex"]),
}))

import type { RoveOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import {
  type TaskActionContext,
  copyTaskFieldFlow,
  cycleVendorFlow,
  renameBranchFlow,
  renameTaskFlow,
} from "../../src/tui/lib/task-actions"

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
  setTitle: ReturnType<typeof vi.fn>
  setBranch: ReturnType<typeof vi.fn>
  setVendor: ReturnType<typeof vi.fn>
}

function makeOrch(overrides: Partial<OrchMock> = {}): OrchMock {
  return {
    setTitle: vi.fn(async () => {}),
    setBranch: vi.fn(async () => {}),
    setVendor: vi.fn(async () => {}),
    ...overrides,
  }
}

function makeCtx(opts: {
  tasks: readonly Task[]
  orch: OrchMock | null
  promptTextResult?: string | undefined
  wireCopyText?: boolean
  copyTextResult?: boolean
}): {
  ctx: TaskActionContext
  promptText: ReturnType<typeof vi.fn>
  copyText: ReturnType<typeof vi.fn>
  notifyError: ReturnType<typeof vi.fn>
  notifyInfo: ReturnType<typeof vi.fn>
  reload: ReturnType<typeof vi.fn>
} {
  const promptText = vi.fn(async () => opts.promptTextResult)
  const copyText = vi.fn(async () => opts.copyTextResult ?? true)
  const notifyError = vi.fn()
  const notifyInfo = vi.fn()
  const reload = vi.fn(async () => {})
  const ctx: TaskActionContext = {
    orch: opts.orch as unknown as RoveOrchestrator | null,
    tasks: () => opts.tasks,
    confirm: async () => true,
    promptText,
    ...(opts.wireCopyText === false ? {} : { copyText }),
    logger: { error: vi.fn() },
    logPrefix: "[test]",
    notifyError,
    notifyInfo,
    reload,
  }
  return { ctx, promptText, copyText, notifyError, notifyInfo, reload }
}

describe("renameTaskFlow", () => {
  test("renames the task title and reloads", async () => {
    const tasks = [makeTask({ id: "t1", title: "old title" })]
    const orch = makeOrch()
    const { ctx, promptText, reload } = makeCtx({ tasks, orch, promptTextResult: "new title" })

    await renameTaskFlow(ctx, "t1")

    expect(promptText).toHaveBeenCalledWith("old title")
    expect(orch.setTitle).toHaveBeenCalledWith("t1", "new title")
    expect(reload).toHaveBeenCalledTimes(1)
  })

  test("cancelled prompt (empty result) skips the RPC", async () => {
    const tasks = [makeTask({ id: "t1" })]
    const orch = makeOrch()
    const { ctx, reload } = makeCtx({ tasks, orch, promptTextResult: undefined })

    await renameTaskFlow(ctx, "t1")

    expect(orch.setTitle).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
  })

  test("RPC failure keeps the typed title and shows the reason in the dialog", async () => {
    const tasks = [makeTask({ id: "t1", title: "old title" })]
    const orch = makeOrch({
      setTitle: vi.fn(async () => {
        throw new Error("boom")
      }),
    })
    const { ctx, promptText, notifyError, reload } = makeCtx({ tasks, orch, promptTextResult: "new title" })
    promptText.mockResolvedValueOnce("new title").mockResolvedValueOnce(undefined)

    await renameTaskFlow(ctx, "t1")

    expect(promptText.mock.calls).toEqual([
      ["old title"],
      ["new title", { error: "Couldn't rename the session: boom" }],
    ])
    expect(notifyError).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
  })

  test("unknown taskId is a no-op", async () => {
    const tasks = [makeTask({ id: "t1" })]
    const orch = makeOrch()
    const { ctx, reload } = makeCtx({ tasks, orch, promptTextResult: "x" })

    await renameTaskFlow(ctx, "nope")

    expect(orch.setTitle).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
  })
})

describe("renameBranchFlow", () => {
  test("renames the branch and reloads", async () => {
    const tasks = [makeTask({ id: "t1", branch: "rove/t1" })]
    const orch = makeOrch()
    const { ctx, promptText, reload } = makeCtx({ tasks, orch, promptTextResult: "feature/foo" })

    await renameBranchFlow(ctx, "t1")

    expect(promptText).toHaveBeenCalledWith("rove/t1", { dialogTitle: "Rename branch", fieldLabel: "branch" })
    expect(orch.setBranch).toHaveBeenCalledWith("t1", "feature/foo")
    expect(reload).toHaveBeenCalledTimes(1)
  })

  test("cancelled prompt skips the RPC", async () => {
    const tasks = [makeTask({ id: "t1" })]
    const orch = makeOrch()
    const { ctx, reload } = makeCtx({ tasks, orch, promptTextResult: undefined })

    await renameBranchFlow(ctx, "t1")

    expect(orch.setBranch).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
  })

  test("RPC failure keeps the typed branch and shows the reason in the dialog", async () => {
    const tasks = [makeTask({ id: "t1", branch: "rove/t1" })]
    const orch = makeOrch({
      setBranch: vi.fn(async () => {
        throw new Error("bad branch name")
      }),
    })
    const { ctx, promptText, notifyError, reload } = makeCtx({ tasks, orch, promptTextResult: "bad name" })
    promptText.mockResolvedValueOnce("bad name").mockResolvedValueOnce(undefined)

    await renameBranchFlow(ctx, "t1")

    expect(promptText.mock.calls).toEqual([
      ["rove/t1", { dialogTitle: "Rename branch", fieldLabel: "branch" }],
      [
        "bad name",
        {
          dialogTitle: "Rename branch",
          fieldLabel: "branch",
          error: "Couldn't rename the branch: bad branch name",
        },
      ],
    ])
    expect(notifyError).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
  })
})

describe("cycleVendorFlow", () => {
  test("cycles to the next vendor within the detected set, notifies, and reloads", async () => {
    const tasks = [makeTask({ id: "t1", vendor: "claude" as Task["vendor"] })]
    const orch = makeOrch()
    const { ctx, notifyInfo, reload } = makeCtx({ tasks, orch })

    await cycleVendorFlow(ctx, "t1")

    expect(orch.setVendor).toHaveBeenCalledWith("t1", "codex", undefined, undefined)
    expect(notifyInfo).toHaveBeenCalledWith(expect.stringContaining("applies on reopen"))
    expect(reload).toHaveBeenCalledTimes(1)
  })

  test("RPC failure surfaces a toast and skips the deferred-rebuild notice + reload", async () => {
    const tasks = [makeTask({ id: "t1", vendor: "claude" as Task["vendor"] })]
    const orch = makeOrch({
      setVendor: vi.fn(async () => {
        throw new Error("nope")
      }),
    })
    const { ctx, notifyError, notifyInfo, reload } = makeCtx({ tasks, orch })

    await cycleVendorFlow(ctx, "t1")

    expect(notifyError).toHaveBeenCalledWith("Couldn't switch the engine: nope")
    expect(notifyInfo).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
  })

  test("unknown taskId is a no-op", async () => {
    const tasks = [makeTask({ id: "t1" })]
    const orch = makeOrch()
    const { ctx } = makeCtx({ tasks, orch })

    await cycleVendorFlow(ctx, "nope")

    expect(orch.setVendor).not.toHaveBeenCalled()
  })

  test("no daemon (orch null) is a no-op", async () => {
    const tasks = [makeTask({ id: "t1" })]
    const { ctx } = makeCtx({ tasks, orch: null })

    await expect(cycleVendorFlow(ctx, "t1")).resolves.toBeUndefined()
  })
})

describe("copyTaskFieldFlow", () => {
  test("branch: copies the stored branch verbatim and toasts it", async () => {
    const tasks = [makeTask({ id: "t1", branch: "feat/copy" })]
    const { ctx, copyText, notifyInfo } = makeCtx({ tasks, orch: makeOrch() })

    await copyTaskFieldFlow(ctx, "t1", "branch")

    expect(copyText).toHaveBeenCalledWith("feat/copy")
    expect(notifyInfo).toHaveBeenCalledTimes(1)
    expect(notifyInfo.mock.calls[0][0]).toContain("feat/copy")
  })

  test("both clipboard channels refused → the failure is named, not a copy toast", async () => {
    const tasks = [makeTask({ id: "t1", branch: "feat/copy" })]
    const { ctx, notifyInfo, notifyError } = makeCtx({
      tasks,
      orch: makeOrch(),
      copyTextResult: false,
    })

    await copyTaskFieldFlow(ctx, "t1", "branch")

    expect(notifyInfo).not.toHaveBeenCalled()
    expect(notifyError).toHaveBeenCalledTimes(1)
    expect(notifyError.mock.calls[0][0]).toContain("clipboard")
  })

  test("path: copies the RECORDED worktree path — never materializes it", async () => {
    const orch = makeOrch()
    const tasks = [makeTask({ id: "t1", worktreePath: "/wt/not-yet" })]
    const { ctx, copyText } = makeCtx({ tasks, orch })

    await copyTaskFieldFlow(ctx, "t1", "path")

    expect(copyText).toHaveBeenCalledWith("/wt/not-yet")
    expect(Object.values(orch).filter((fn) => fn.mock.calls.length > 0)).toEqual([])
  })

  test("id: copies the task id `rove api --task-id` takes, even before the worktree exists", async () => {
    const tasks = [makeTask({ id: "t1", branch: "", worktreePath: "" })]
    const { ctx, copyText, notifyInfo } = makeCtx({ tasks, orch: makeOrch() })

    await copyTaskFieldFlow(ctx, "t1", "id")

    expect(copyText).toHaveBeenCalledWith("t1")
    expect(notifyInfo.mock.calls[0][0]).toContain("t1")
  })

  test("tab: copies the --task-id/--tab pair `rove api send` takes to reach that one tab", async () => {
    const tasks = [makeTask({ id: "t1" })]
    const { ctx, copyText, notifyInfo } = makeCtx({ tasks, orch: makeOrch() })

    await copyTaskFieldFlow(ctx, "t1", "tab", "tab-3")

    expect(copyText).toHaveBeenCalledWith("--task-id t1 --tab tab-3")
    expect(notifyInfo.mock.calls[0][0]).toContain("--tab tab-3")
  })

  test("an empty branch (dir row) copies nothing and shows no toast", async () => {
    const tasks = [makeTask({ id: "t1", branch: "", kind: "dir" })]
    const { ctx, copyText, notifyInfo } = makeCtx({ tasks, orch: makeOrch() })

    await copyTaskFieldFlow(ctx, "t1", "branch")

    expect(copyText).not.toHaveBeenCalled()
    expect(notifyInfo).not.toHaveBeenCalled()
  })

  test("a host with no clipboard writer is a silent no-op, not a crash", async () => {
    const tasks = [makeTask({ id: "t1" })]
    const { ctx, notifyInfo } = makeCtx({ tasks, orch: makeOrch(), wireCopyText: false })

    await expect(copyTaskFieldFlow(ctx, "t1", "path")).resolves.toBeUndefined()
    expect(notifyInfo).not.toHaveBeenCalled()
  })
})
