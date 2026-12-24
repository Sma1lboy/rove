import { vendorsWithQuotaProbe } from "@sma1lboy/rove-core/engine/core/registry.ts"
import type {
  DaemonOrchestrator,
  DaemonTask,
  EngineQuotaUsage,
} from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import {
  dueQuotaResumes,
  exhaustedResetAtMs,
  quotaResumeContinuePrompt,
  scheduleQuotaResume,
  startQuotaResumeRunner,
} from "@sma1lboy/rove-daemon/daemon/quota/quota-resume.ts"
import { QuotaUsageCache } from "@sma1lboy/rove-daemon/daemon/quota/quota-usage-cache.ts"
import type { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import type { DaemonRuntimeAdapter } from "@sma1lboy/rove-daemon/daemon/runtime/runtime.ts"
import { describe, expect, it, vi } from "vitest"
import { daemonRuntime } from "../../src/core/daemon-runtime.ts"

const NOW = Date.parse("2026-07-27T12:00:00.000Z")
const PAST = new Date(NOW - 1000).toISOString()
const FUTURE = new Date(NOW + 60 * 60 * 1000).toISOString()

function task(id: string, overrides: Partial<DaemonTask> = {}): DaemonTask {
  return {
    id,
    title: id,
    repo: "/repo",
    branch: "branch",
    worktreePath: `/wt/${id}`,
    kind: "task",
    status: "in_progress",
    vendor: "claude",
    createdAt: PAST,
    updatedAt: PAST,
    ...overrides,
  }
}

const schedule = (resumeAt: string) => ({ resumeAt, requestedAt: PAST })

describe("dueQuotaResumes", () => {
  it("selects only armed tasks whose resumeAt has passed", () => {
    const due = dueQuotaResumes(
      [task("due", { quotaResume: schedule(PAST) }), task("later", { quotaResume: schedule(FUTURE) }), task("unarmed")],
      NOW,
    )
    expect(due.map((t) => t.id)).toEqual(["due"])
  })

  it("skips deleting, worktree-less, and unparseable schedules", () => {
    const due = dueQuotaResumes(
      [
        task("deleting", {
          quotaResume: schedule(PAST),
          deletion: { phase: "queued", force: false, requestedAt: PAST },
        }),
        task("no-wt", { quotaResume: schedule(PAST), worktreePath: "" }),
        task("garbage", { quotaResume: schedule("not-a-date") }),
      ],
      NOW,
    )
    expect(due).toEqual([])
  })
})

function fakeOrch(tasks: DaemonTask[]): DaemonOrchestrator & { setQuotaResume: ReturnType<typeof vi.fn> } {
  return {
    listTasks: () => tasks,
    getTask: (id: string) => tasks.find((t) => t.id === id),
    setQuotaResume: vi.fn(async () => {}),
  } as unknown as DaemonOrchestrator & { setQuotaResume: ReturnType<typeof vi.fn> }
}

const RUNTIME = { defaultTaskVendor: "claude" } as unknown as DaemonRuntimeAdapter

function fakeCache(usage: EngineQuotaUsage | null): QuotaUsageCache & { get: ReturnType<typeof vi.fn> } {
  return { get: vi.fn(async () => usage) } as unknown as QuotaUsageCache & { get: ReturnType<typeof vi.fn> }
}

const exhaustedUsage = (resetsAt: number): EngineQuotaUsage => ({
  windows: [{ kind: "session", label: "5h", percent: 100, resetsAt }],
  capturedAt: NOW,
})

describe("exhaustedResetAtMs", () => {
  it("returns the earliest future reset among exhausted windows only", () => {
    const usage: EngineQuotaUsage = {
      windows: [
        { kind: "session", label: "5h", percent: 40, resetsAt: NOW + 1000 },
        { kind: "weekly_all", label: "7d", percent: 100, resetsAt: NOW + 5000 },
        { kind: "weekly_scoped", label: "Fable", percent: 100, resetsAt: NOW + 2000 },
      ],
      capturedAt: NOW,
    }
    expect(exhaustedResetAtMs(usage, NOW)).toBe(NOW + 2000)
  })
})

describe("scheduleQuotaResume", () => {
  it("drops cached quota and skips polls and rate-limit probes only for the disabled engine", async () => {
    let enabled = true
    const quotaUsage = vi.fn(async () => exhaustedUsage(NOW + 5000))
    const runtime = { ...daemonRuntime, quotaUsage, quotaEnabled: (vendor: string) => enabled || vendor !== "claude" }
    const publish = vi.fn()
    const cache = new QuotaUsageCache(runtime, { publish } as unknown as DaemonEventBus, () => NOW)
    await cache.refreshIfDue("claude")
    expect(cache.peek("claude")).toBeTruthy()
    enabled = false
    const orch = fakeOrch([task("limited")])
    await scheduleQuotaResume(orch, runtime, cache, "limited", () => NOW)
    expect(orch.setQuotaResume).not.toHaveBeenCalled()
    expect(cache.peek("claude")).toBeNull()
    expect(publish).toHaveBeenLastCalledWith("usage.snapshot", { usage: {} })
    await cache.refreshIfDue("claude")
    await cache.refreshIfDue("codex")
    expect(quotaUsage.mock.calls).toEqual([["claude"], ["codex"]])
    enabled = true
    await cache.refreshIfDue("claude")
    expect(cache.peek("claude")).toBeTruthy()
  })

  it("arms the schedule from the cached usage's exhausted reset time", async () => {
    const orch = fakeOrch([task("t1")])
    const cache = fakeCache(exhaustedUsage(NOW + 5000))
    await scheduleQuotaResume(orch, RUNTIME, cache, "t1", () => NOW)
    expect(cache.get).toHaveBeenCalledWith("claude", 0)
    expect(orch.setQuotaResume).toHaveBeenCalledWith("t1", {
      resumeAt: new Date(NOW + 5000).toISOString(),
      requestedAt: new Date(NOW).toISOString(),
    })
  })

  it("arms nothing for an engine with no quota probe (kimi), badge only", async () => {
    const orch = fakeOrch([task("t1", { vendor: "kimi" })])
    const runtime = { defaultTaskVendor: "claude" } as unknown as DaemonRuntimeAdapter
    const cache = {
      get: vi.fn(async (vendor: string) => (await daemonRuntime.quotaUsage(vendor as never)) ?? null),
    } as unknown as QuotaUsageCache & { get: ReturnType<typeof vi.fn> }

    await scheduleQuotaResume(orch, runtime, cache, "t1", () => NOW)

    expect(cache.get).toHaveBeenCalledWith("kimi", 0)
    expect(orch.setQuotaResume).not.toHaveBeenCalled()
    expect(vendorsWithQuotaProbe()).toEqual(["claude", "codex"])
  })
})

describe("startQuotaResumeRunner", () => {
  it("discards an already armed resume if checks were disabled before it came due", async () => {
    const orch = fakeOrch([task("limited", { quotaResume: schedule(PAST) })])
    const deliverPromptToLiveEngine = vi.fn()
    const runtime = { ...daemonRuntime, quotaEnabled: () => false, deliverPromptToLiveEngine }
    const stop = startQuotaResumeRunner(orch, runtime, 5, () => NOW)
    try {
      await vi.waitFor(() => expect(orch.setQuotaResume).toHaveBeenCalledWith("limited", null))
      expect(deliverPromptToLiveEngine).not.toHaveBeenCalled()
    } finally {
      stop()
    }
  })

  it("clears the schedule before delivering the continue prompt into the live session", async () => {
    const order: string[] = []
    const due = task("t1", { quotaResume: schedule(PAST) })
    const orch = fakeOrch([due])
    orch.setQuotaResume.mockImplementation(async () => {
      order.push("clear")
    })
    const deliverPromptToLiveEngine = vi.fn(async () => {
      order.push("deliver")
      return true
    })
    const runtime = { deliverPromptToLiveEngine } as unknown as DaemonRuntimeAdapter

    const stop = startQuotaResumeRunner(orch, runtime, 5, () => NOW)
    try {
      await vi.waitFor(() => expect(deliverPromptToLiveEngine).toHaveBeenCalled())
    } finally {
      stop()
    }

    expect(order.slice(0, 2)).toEqual(["clear", "deliver"])
    expect(orch.setQuotaResume).toHaveBeenCalledWith("t1", null)
    expect(deliverPromptToLiveEngine).toHaveBeenCalledWith(
      { id: "t1", vendor: "claude", worktreePath: "/wt/t1", scope: { claimed: [] } },
      quotaResumeContinuePrompt(undefined),
    )
  })

  it("resumes in the language the task's user writes in", async () => {
    const orch = fakeOrch([task("t1", { quotaResume: schedule(PAST), observedLanguage: "zh" })])
    const prompts: string[] = []
    const deliverPromptToLiveEngine = vi.fn(async (_target: unknown, prompt: string) => {
      prompts.push(prompt)
      return true
    })
    const runtime = { deliverPromptToLiveEngine } as unknown as DaemonRuntimeAdapter

    const stop = startQuotaResumeRunner(orch, runtime, 5, () => NOW)
    try {
      await vi.waitFor(() => expect(deliverPromptToLiveEngine).toHaveBeenCalled())
    } finally {
      stop()
    }
    expect(prompts[0]).toContain("继续这个任务")
  })

  const menu = () =>
    Object.assign(new Error('not sent: a menu with "Stop and wait for limit to reset" highlighted'), {
      code: "AWAITING_PERMISSION",
      data: { tabIds: ["tab-2"] },
    })

  function limited() {
    let current = task("t1", { quotaResume: schedule(PAST) })
    const setQuotaResume = vi.fn(async (_id: string, next: DaemonTask["quotaResume"] | null) => {
      current = { ...current, quotaResume: next ?? undefined }
    })
    const orch = { listTasks: () => [current], getTask: () => current, setQuotaResume } as unknown as DaemonOrchestrator
    return { orch, now: () => current }
  }

  it("keeps the schedule while Claude's own limit menu is open, says so once in the Inbox, and resumes after it", async () => {
    const { orch, now } = limited()
    let answered = false
    const deliver = vi.fn(async () => {
      if (!answered) throw menu()
      return true
    })
    const record = vi.fn(async () => {})
    const runtime = { deliverPromptToLiveEngine: deliver } as unknown as DaemonRuntimeAdapter
    const stop = startQuotaResumeRunner(orch, runtime, 5, () => NOW, undefined, undefined, undefined, { record })
    try {
      await vi.waitFor(() => expect(deliver.mock.calls.length).toBeGreaterThan(2))
      expect(record.mock.calls).toEqual([["t1", "awaiting-input", { waiting: "input", note: menu().message }, "tab-2"]])
      answered = true
      await vi.waitFor(() => expect(now().quotaResume).toBeUndefined())
    } finally {
      stop()
    }
  })

  it("keeps the schedule when the engine itself reports a menu", async () => {
    const { orch, now } = limited()
    const deliver = vi.fn(async () => true)
    const check = vi.fn(() => ({ run: false, reason: "awaiting-permission" }) as const)
    const runtime = { deliverPromptToLiveEngine: deliver } as unknown as DaemonRuntimeAdapter
    const stop = startQuotaResumeRunner(orch, runtime, 5, () => NOW, undefined, { check, freshQuota: () => undefined })
    try {
      await vi.waitFor(() => expect(check.mock.calls.length).toBeGreaterThan(1))
      expect(now().quotaResume).toEqual(schedule(PAST))
      expect(deliver).not.toHaveBeenCalled()
    } finally {
      stop()
    }
  })
})
