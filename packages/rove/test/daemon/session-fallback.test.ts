import { DaemonActivityRegistry } from "@sma1lboy/rove-daemon/daemon/activity/activity-registry.ts"
import { SessionFallback } from "@sma1lboy/rove-daemon/daemon/quota/session-fallback.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { expect, it, vi } from "vitest"
import { dispatch, fakeCtx } from "./handler-test-context.ts"

function harness() {
  const worker = { id: "w", vendor: "codex", title: "check changes", worktreePath: "/repo", branch: "audit" }
  const { ctx } = fakeCtx({ getTask: () => worker, listTasks: () => [worker], setQuotaResume: vi.fn() })
  const invokeApi = vi.fn(async () => ({ ok: true, result: { taskId: "next" } }) as unknown)
  const fallback = new SessionFallback()
  const notifyEngineSwitch = vi.fn()
  const children = new Map<string, string | undefined>()
  Object.assign(ctx, {
    sessionFallback: fallback,
    activity: new DaemonActivityRegistry(new DaemonEventBus()),
    runtime: {
      ...ctx.runtime,
      availableEngineIds: async () => ["codex", "claude", "antigravity"],
      getPersistedString: () => "codex,claude:sonnet,antigravity",
      invokeApi,
    },
    tabs: {
      apply: (id: string, ops: { set?: { fallbackChildId: string } }[]) =>
        children.set(id, ops[0]?.set?.fallbackChildId),
      get: (id: string) => ({
        state: {
          tabs: [
            {
              fallbackChildId: children.get(id),
              id: "tab-2",
              kind: "engine",
              vendor: worker.vendor,
              sessionId: "session",
            },
          ],
        },
      }),
    },
    inbox: { ...ctx.inbox, notifyEngineSwitch },
    gates: { list: () => [] },
  })
  const fail = () =>
    dispatch(
      "engine.reportEvent",
      {
        taskId: "w",
        tabId: "tab-2",
        kind: "turn-failed",
        detail: { failure: "other", note: "You've hit your usage limit. Resets in 3h." },
      },
      ctx,
    )
  return { ctx, worker, fail, invokeApi, notifyEngineSwitch, fallback }
}

it("hands over the exact source tab once without arming a second continuation", async () => {
  const h = harness()
  await h.fail()
  await h.fail()
  await vi.waitFor(() => expect(h.notifyEngineSwitch).toHaveBeenCalledTimes(1))
  const restarted = new SessionFallback()
  await restarted.continue(h.ctx, "w", "tab-2", "quota")
  expect(h.invokeApi).toHaveBeenCalledTimes(1)
  expect(h.invokeApi).toHaveBeenCalledWith(
    "add",
    {
      parent: "w",
      "no-worktree": true,
      "no-dispatcher": true,
      "handoff-from": "tab-2",
      command: "claude",
      model: "sonnet",
    },
    h.ctx.daemon.socketPath,
  )
  expect(h.ctx.orch.setQuotaResume).not.toHaveBeenCalled()
  expect(h.notifyEngineSwitch).toHaveBeenCalledWith("check changes", "claude:sonnet", "quota", "next")
})

it("moves past a failed backup launch and tries the primary again once its quota resets", async () => {
  const h = harness()
  const now = vi.spyOn(Date, "now").mockReturnValue(1800000000000)
  try {
    h.invokeApi.mockResolvedValueOnce({ ok: false, error: { code: "ENGINE_NOT_RUNNING" } })
    await h.fallback.continue(h.ctx, "w", "tab-2", "quota", "Resets in 30m")
    expect(h.notifyEngineSwitch).toHaveBeenCalledWith("check changes", "antigravity", "startup", "next")
    now.mockReturnValue(1800001800000)
    h.worker.vendor = "antigravity"
    Object.assign(h.ctx, {
      engineEvents: { recent: () => [{ kind: "session-start", tabId: "tab-2", at: Date.now() }] },
    })
    await h.fallback.continue(h.ctx, "next", "tab-2", "startup")
    expect(h.notifyEngineSwitch).toHaveBeenLastCalledWith("check changes", "codex", "startup", "next")
  } finally {
    now.mockRestore()
  }
})

it("keeps the reset timer when there is no transcript to hand off", async () => {
  const h = harness()
  h.invokeApi.mockResolvedValueOnce({ ok: false, error: { code: "NO_TRANSCRIPT" } })
  await h.fail()
  await vi.waitFor(() => expect(h.ctx.orch.setQuotaResume).toHaveBeenCalledTimes(1))
  expect(h.notifyEngineSwitch).not.toHaveBeenCalled()
  expect(h.invokeApi).toHaveBeenCalledTimes(1)
})

it("does not send a routine or a gated session into a child", async () => {
  const h = harness()
  Object.assign(h.ctx.gates, { list: () => [{ id: "g-1" }] })
  await h.fallback.continue(h.ctx, "w", "tab-2", "startup")
  Object.assign(h.ctx.gates, { list: () => [] })
  Object.assign(h.worker, { routine: { automationId: "routine" } })
  await h.fallback.continue(h.ctx, "w", "tab-2", "quota")
  expect(h.invokeApi).not.toHaveBeenCalled()
})

it("passes the original tab prompt when startup failed before the first conversation", async () => {
  const h = harness()
  Object.assign(h.ctx.tabs!, {
    get: () => ({ state: { tabs: [{ id: "tab-2", kind: "engine", initialPrompt: "finish docs" }] } }),
  })
  const spawnChildTask = vi.fn(async () => ({ task: { id: "fresh" } }))
  Object.assign(h.ctx.orch, { spawnChildTask })
  h.invokeApi.mockResolvedValueOnce({ ok: false, error: { code: "NO_CONVERSATION" } })
  expect(await h.fallback.continue(h.ctx, "w", "tab-2", "startup")).toBe(true)
  expect(spawnChildTask).toHaveBeenCalledWith(
    expect.objectContaining({
      parentTaskId: "w",
      worktree: false,
      model: "sonnet",
      vendor: "claude",
      prompt: "finish docs",
    }),
  )
  expect(h.invokeApi).toHaveBeenLastCalledWith(
    "send",
    { "task-id": "fresh", plain: true, prompt: "finish docs" },
    h.ctx.daemon.socketPath,
  )
  expect(h.notifyEngineSwitch).toHaveBeenCalledTimes(1)
})

it("does not switch engines for a service overload", async () => {
  const h = harness()
  await dispatch(
    "engine.reportEvent",
    {
      taskId: "w",
      tabId: "tab-2",
      kind: "turn-failed",
      detail: { failure: "rate_limit", note: "API Error: 529 Overloaded" },
    },
    h.ctx,
  )
  expect(h.invokeApi).not.toHaveBeenCalled()
})

it("does not restart work the user interrupted when the process exits", async () => {
  const h = harness()
  Object.assign(h.ctx, {
    engineEvents: { recent: () => [{ kind: "turn-interrupted", tabId: "tab-2", at: Date.now() }] },
  })
  await h.fallback.continue(h.ctx, "w", "tab-2", "startup")
  expect(h.invokeApi).not.toHaveBeenCalled()
})

it("stops at an ambiguous delivery rather than starting a second child", async () => {
  const h = harness()
  h.invokeApi.mockResolvedValueOnce({ ok: false, error: { code: "NOT_DELIVERED", taskId: "child" } })
  await h.fallback.continue(h.ctx, "w", "tab-2", "quota")
  expect(h.invokeApi).toHaveBeenCalledTimes(1)
})

it("leaves a previously established session alone when the daemon has no launch evidence", async () => {
  const h = harness()
  await h.fallback.continue(h.ctx, "w", "tab-2", "startup")
  expect(h.invokeApi).not.toHaveBeenCalled()
})
