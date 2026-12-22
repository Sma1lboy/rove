import { describe, expect, test, vi } from "vitest"

vi.mock("@sma1lboy/rove-core/state/repos/repos.ts", () => ({
  getSavedRepos: () => ["/repo"],
  addSavedRepo: (p: string) => mockAddSavedRepo(p),
  resolveMainRepoRoot: (p: string) => mockMainRoot(p),
}))
const mockMainRoot = vi.fn((path: string) => path)
const mockAddSavedRepo = vi.fn((path: string) => ({ added: false, path, total: 1 }))
vi.mock("@sma1lboy/rove-core/engine/routing/account-detect.ts", () => ({
  availableEngineIds: () => mockAvailableEngineIds(),
}))
const mockAvailableEngineIds = vi.fn(async () => ["claude"])

import type { RoveOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { NewTaskInput } from "../../src/tui/component/new-task-dialog/state"
import { type CreateTaskContext, createTaskFlow } from "../../src/tui/lib/task-create-flow"

type AdoptItem = { worktreePath: string; branch: string }

function makeCreateCtx(opts: {
  adopt?: readonly AdoptItem[]
  adoptWorktree?: (input: { worktreePath: string }) => Promise<{ id: string }>
  createTask?: (input: { repo: string; baseRef?: string; vendor: unknown }) => Promise<{ id: string }>
  promptNewTask?: CreateTaskContext["promptNewTask"]
  orch?: RoveOrchestrator | null
}): {
  ctx: CreateTaskContext
  notifyInfo: ReturnType<typeof vi.fn>
  notifyError: ReturnType<typeof vi.fn>
  reload: ReturnType<typeof vi.fn>
  selectTask: ReturnType<typeof vi.fn>
  enterTask: ReturnType<typeof vi.fn>
  adoptWorktree: ReturnType<typeof vi.fn>
  createTask: ReturnType<typeof vi.fn>
  rememberVendor: ReturnType<typeof vi.fn>
  logger: { error: ReturnType<typeof vi.fn> }
} {
  const notifyInfo = vi.fn()
  const notifyError = vi.fn()
  const reload = vi.fn(async () => {})
  const selectTask = vi.fn()
  const enterTask = vi.fn(async () => {})
  const adoptWorktree = vi.fn(opts.adoptWorktree ?? (async ({ worktreePath }) => ({ id: worktreePath })))
  const createTask = vi.fn(opts.createTask ?? (async () => ({ id: "created-id" })))
  const rememberVendor = vi.fn()
  const logger = { error: vi.fn() }
  const innerOrch = {
    adoptWorktree,
    createTask,
    discoverAdoptableWorktrees: vi.fn(async () => []),
  } as unknown as RoveOrchestrator
  const orch = opts.orch === undefined ? innerOrch : opts.orch
  const ctx: CreateTaskContext = {
    orch,
    tasks: () => [],
    confirm: async () => true,
    promptText: async () => undefined,
    logger,
    logPrefix: "[test]",
    notifyInfo,
    notifyError,
    reload,
    selectTask,
    enterTask,
    lastVendor: () => "claude" as never,
    rememberVendor,
    promptNewTask:
      opts.promptNewTask ??
      (async () => ({ mode: "adopt", repo: "/repo", vendor: "claude" as never, adopt: opts.adopt ?? [] })),
  }
  return {
    ctx,
    notifyInfo,
    notifyError,
    reload,
    selectTask,
    enterTask,
    adoptWorktree,
    createTask,
    rememberVendor,
    logger,
  }
}

describe("createTaskFlow — adopt summary", () => {
  test("all adopted: info summary + focuses the last one", async () => {
    const adopt = [
      { worktreePath: "/wt/a", branch: "a" },
      { worktreePath: "/wt/b", branch: "b" },
    ]
    const { ctx, notifyInfo, notifyError, reload, selectTask, enterTask } = makeCreateCtx({
      adopt,
      adoptWorktree: async ({ worktreePath }) => ({ id: worktreePath === "/wt/a" ? "id-a" : "id-b" }),
    })

    await createTaskFlow(ctx)

    expect(notifyError).not.toHaveBeenCalled()
    const summary = notifyInfo.mock.calls.map((c) => String(c[0]))
    expect(summary.some((m) => /2/.test(m))).toBe(true)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(selectTask).toHaveBeenCalledWith("id-b")
    expect(enterTask).toHaveBeenCalledWith("id-b")
  })

  test("partial: one fails — the succeeded task still surfaces (N/M summary, not a generic error)", async () => {
    const adopt = [
      { worktreePath: "/wt/ok", branch: "ok" },
      { worktreePath: "/wt/bad", branch: "bad" },
    ]
    const { ctx, notifyInfo, notifyError, reload, selectTask, enterTask } = makeCreateCtx({
      adopt,
      adoptWorktree: async ({ worktreePath }) => {
        if (worktreePath === "/wt/bad") throw new Error("boom")
        return { id: "id-ok" }
      },
    })

    await createTaskFlow(ctx)

    expect(notifyError).not.toHaveBeenCalled()
    const summary = notifyInfo.mock.calls.map((c) => String(c[0]))
    expect(summary.some((m) => /1\/2/.test(m))).toBe(true)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(selectTask).toHaveBeenCalledWith("id-ok")
    expect(enterTask).toHaveBeenCalledWith("id-ok")
  })

  test("all fail: error toast, no reload / focus", async () => {
    const adopt = [{ worktreePath: "/wt/x", branch: "x" }]
    const { ctx, notifyError, reload, selectTask, enterTask } = makeCreateCtx({
      adopt,
      adoptWorktree: async () => {
        throw new Error("nope")
      },
    })

    await createTaskFlow(ctx)

    expect(notifyError).toHaveBeenCalledTimes(1)
    expect(String(notifyError.mock.calls[0]?.[0])).toMatch(/nope/)
    expect(reload).not.toHaveBeenCalled()
    expect(selectTask).not.toHaveBeenCalled()
    expect(enterTask).not.toHaveBeenCalled()
  })
})

describe("createTaskFlow — create mode + guards", () => {
  test("the engine starts with the create, before the row is entered; a failed start keeps the row, selected, to retry from", async () => {
    const promptNewTask = vi.fn(async () => ({
      mode: "create" as const,
      repo: "/repo",
      baseRef: "main",
      vendor: "claude",
    }))
    const order: string[] = []
    const started = makeCreateCtx({ createTask: async () => ({ id: "new-id" }), promptNewTask })
    started.enterTask.mockImplementation(async (id: string) => void order.push(`enter:${id}`))
    await createTaskFlow({ ...started.ctx, openEngine: async (id) => void order.push(`engine:${id}`) })
    expect(order).toEqual(["engine:new-id", "enter:new-id"])

    const failed = makeCreateCtx({ createTask: async () => ({ id: "new-id" }), promptNewTask })
    await createTaskFlow({
      ...failed.ctx,
      openEngine: async () => {
        throw new Error("ENGINE_LIMIT: 4 engines are running")
      },
    })
    expect(failed.notifyError).toHaveBeenCalledWith(expect.any(String), {
      key: "task-create",
      hint: expect.stringContaining("ENGINE_LIMIT"),
    })
    expect(failed.notifyInfo).toHaveBeenCalledWith("Creating task…", { key: "task-create" })
    expect(failed.selectTask).toHaveBeenCalledWith("new-id")
    expect(failed.enterTask).not.toHaveBeenCalled()
  })

  test("create mode: calls task.create, remembers the vendor, saves the repo, lands on the new task", async () => {
    const promptNewTask = vi.fn(async () => ({
      mode: "create" as const,
      repo: "/repo",
      baseRef: "main",
      vendor: "claude",
    }))
    const { ctx, createTask, reload, selectTask, enterTask, rememberVendor } = makeCreateCtx({
      createTask: async () => ({ id: "new-id" }),
      promptNewTask,
    })

    await createTaskFlow(ctx)

    expect(createTask).toHaveBeenCalledWith({ repo: "/repo", baseRef: "main", vendor: "claude" })
    expect(rememberVendor).toHaveBeenCalledWith("claude")
    expect(reload).toHaveBeenCalledTimes(1)
    expect(selectTask).toHaveBeenCalledWith("new-id")
    expect(enterTask).toHaveBeenCalledWith("new-id")
  })

  test("a seed opens the dialog on that repo and branch instead of the cursor's", async () => {
    const promptNewTask = vi.fn(
      async (_repo: string, _repos: readonly string[], _opts: { initialBaseRef?: string }) => ({
        mode: "create" as const,
        repo: "/repos/api",
        baseRef: "feat/schema",
        vendor: "claude",
      }),
    )
    const { ctx, createTask } = makeCreateCtx({ promptNewTask })

    await createTaskFlow(ctx, { repo: "/repos/api", baseRef: "feat/schema" })

    expect(promptNewTask.mock.calls[0]?.[0]).toBe("/repos/api")
    expect(promptNewTask.mock.calls[0]?.[2].initialBaseRef).toBe("feat/schema")
    expect(createTask).toHaveBeenCalledWith({ repo: "/repos/api", baseRef: "feat/schema", vendor: "claude" })
  })

  test("extra repos reach task.create in pick order, the dialog's repo staying the primary", async () => {
    const promptNewTask = vi.fn(async () => ({
      mode: "create" as const,
      repo: "/repo",
      baseRef: "main",
      vendor: "claude",
      extraRepos: ["/other/api", "/other/docs"],
    }))
    const { ctx, createTask } = makeCreateCtx({ createTask: async () => ({ id: "new-id" }), promptNewTask })

    await createTaskFlow(ctx)

    expect(createTask).toHaveBeenCalledWith({
      repo: "/repo",
      baseRef: "main",
      vendor: "claude",
      extraRepos: [{ repo: "/other/api" }, { repo: "/other/docs" }],
    })
  })

  test("a first message hands the host the extra repos too, and creates nothing itself", async () => {
    const promptNewTask = vi.fn(async () => ({
      mode: "create" as const,
      repo: "/repo",
      baseRef: "main",
      vendor: "claude",
      prompt: "go",
      extraRepos: ["/other/api"],
    }))
    const { ctx, createTask } = makeCreateCtx({ promptNewTask })
    const startWithPrompt = vi.fn()

    await createTaskFlow({ ...ctx, startWithPrompt })

    expect(startWithPrompt).toHaveBeenCalledWith(
      "/repo",
      expect.objectContaining({ prompt: "go", baseRef: "main", extraRepos: ["/other/api"] }),
    )
    expect(createTask).not.toHaveBeenCalled()
  })

  test("extra repos are keyed by their main checkout, like the primary", async () => {
    mockMainRoot.mockImplementation((p) => (p === "/wt/api-task" ? "/other/api" : p))
    try {
      const promptNewTask = vi.fn(async () => ({
        mode: "create" as const,
        repo: "/repo",
        baseRef: "main",
        vendor: "claude",
        prompt: "go",
        extraRepos: ["/wt/api-task"],
      }))
      const { ctx } = makeCreateCtx({ promptNewTask })
      const startWithPrompt = vi.fn()

      await createTaskFlow({ ...ctx, startWithPrompt })

      expect(startWithPrompt).toHaveBeenCalledWith("/repo", expect.objectContaining({ extraRepos: ["/other/api"] }))
    } finally {
      mockMainRoot.mockImplementation((p) => p)
    }
  })

  test("create mode failure surfaces a toast and skips reload/selection", async () => {
    const promptNewTask = vi.fn(async () => ({
      mode: "create" as const,
      repo: "/repo",
      baseRef: "main",
      vendor: "claude",
    }))
    const { ctx, notifyError, reload, selectTask } = makeCreateCtx({
      createTask: async () => {
        throw new Error("git worktree add failed")
      },
      promptNewTask,
    })

    await createTaskFlow(ctx)

    expect(notifyError).toHaveBeenCalledWith("Couldn't create the session: git worktree add failed", {
      key: "task-create",
    })
    expect(reload).not.toHaveBeenCalled()
    expect(selectTask).not.toHaveBeenCalled()
  })

  test("dialog cancelled (promptNewTask returns undefined) is a no-op", async () => {
    const promptNewTask = vi.fn(async () => undefined)
    const { ctx, reload, rememberVendor } = makeCreateCtx({ promptNewTask })

    await createTaskFlow(ctx)

    expect(rememberVendor).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
  })

  test("no engine CLI detected surfaces an info notice but still proceeds", async () => {
    mockAvailableEngineIds.mockResolvedValueOnce([])
    const promptNewTask = vi.fn(async () => ({
      mode: "create" as const,
      repo: "/repo",
      baseRef: "main",
      vendor: "claude",
    }))
    const { ctx, notifyInfo, createTask } = makeCreateCtx({ promptNewTask })

    await createTaskFlow(ctx)

    expect(notifyInfo).toHaveBeenCalledWith(expect.stringContaining("No engine CLI detected"))
    expect(createTask).toHaveBeenCalled()
  })

  test("forwards addSavedRepo's normalized root to createTask and rememberVendor", async () => {
    mockAddSavedRepo.mockImplementationOnce(() => ({ added: true, path: "/repo", total: 1 }))
    const promptNewTask = vi.fn(async () => ({
      mode: "create" as const,
      repo: "/repo/packages/app",
      baseRef: "main",
      vendor: "claude",
    }))
    const { ctx, createTask, rememberVendor } = makeCreateCtx({ promptNewTask })

    await createTaskFlow(ctx)

    expect(createTask).toHaveBeenCalledWith(expect.objectContaining({ repo: "/repo" }))
    expect(rememberVendor).toHaveBeenCalledWith("claude")
  })

  test("no daemon (orch null): saves the repo/vendor choice but logs instead of creating", async () => {
    const promptNewTask = vi.fn(async () => ({
      mode: "create" as const,
      repo: "/repo",
      baseRef: "main",
      vendor: "claude",
    }))
    const { ctx, rememberVendor, notifyInfo, reload, logger } = makeCreateCtx({ orch: null, promptNewTask })

    await createTaskFlow(ctx)

    expect(rememberVendor).toHaveBeenCalledWith("claude")
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining("no daemon"))
    expect(notifyInfo).not.toHaveBeenCalledWith(expect.stringContaining("Creating task"))
    expect(reload).not.toHaveBeenCalled()
  })
})

describe("createTaskFlow — No folder", () => {
  test("opens on No folder without a seed, on the seed's project with one", async () => {
    const promptNewTask = vi.fn<CreateTaskContext["promptNewTask"]>(async () => undefined)
    const { ctx } = makeCreateCtx({ promptNewTask })

    await createTaskFlow(ctx)
    await createTaskFlow(ctx, { repo: "/repo" })

    expect(promptNewTask.mock.calls.map((call) => call[0])).toEqual(["", "/repo"])
  })

  test("a No folder pick opens a no-project session with the message, creating no task", async () => {
    mockAddSavedRepo.mockClear()
    const openScratch = vi.fn()
    const { ctx, createTask, rememberVendor } = makeCreateCtx({
      promptNewTask: async () => ({ mode: "scratch", vendor: "codex", prompt: "hello" }),
    })

    await createTaskFlow({ ...ctx, openScratch })

    expect(openScratch).toHaveBeenCalledWith("codex", "hello", {})
    expect(rememberVendor).toHaveBeenCalledWith("codex")
    expect(mockAddSavedRepo).not.toHaveBeenCalled()
    expect(createTask).not.toHaveBeenCalled()
  })

  test("a non-git folder opens a session in that folder, with no worktree task and no saved project", async () => {
    mockAddSavedRepo.mockClear()
    const openScratch = vi.fn()
    const { ctx, createTask } = makeCreateCtx({
      promptNewTask: async () => ({ mode: "scratch", dir: "/home/u/Work", vendor: "claude", prompt: "hello" }),
    })

    await createTaskFlow({ ...ctx, openScratch })

    expect(openScratch).toHaveBeenCalledWith("claude", "hello", { dir: "/home/u/Work" })
    expect(mockAddSavedRepo).not.toHaveBeenCalled()
    expect(createTask).not.toHaveBeenCalled()
  })
})

describe("createTaskFlow — remembers the model and effort per engine", () => {
  test("a started session remembers its pick; a tier start, an adopt and an open leave it alone", async () => {
    const rememberPick = vi.fn()
    const recallPick = vi.fn(() => ({ model: "opus" }))
    let seenOpts: { recallPick?: unknown } | undefined
    const start = (input: NewTaskInput) => {
      const { ctx } = makeCreateCtx({
        promptNewTask: async (_repo, _repos, opts) => {
          seenOpts = opts
          return input
        },
      })
      return createTaskFlow({ ...ctx, rememberPick, recallPick })
    }

    await start({
      mode: "create",
      repo: "/repo",
      baseRef: "main",
      vendor: "claude",
      model: "opus",
      modelEffort: "high",
    })
    expect(seenOpts?.recallPick).toBe(recallPick)
    expect(rememberPick).toHaveBeenCalledWith("claude", { model: "opus", modelEffort: "high" })

    rememberPick.mockClear()
    await start({ mode: "create", repo: "/repo", baseRef: "main", vendor: "claude", model: "x", tier: "fast" })
    await start({ mode: "adopt", repo: "/repo", vendor: "claude", adopt: [] })
    expect(rememberPick).not.toHaveBeenCalled()

    await start({ mode: "scratch", vendor: "codex", prompt: "hi" })
    expect(rememberPick).toHaveBeenCalledWith("codex", { model: undefined, modelEffort: undefined })
  })
})
