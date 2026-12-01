import { vendorsWithQuotaProbe } from "@sma1lboy/rove-core/engine/registry.ts"
import type { DaemonOrchestrator, DaemonTask, EngineQuotaUsage } from "@sma1lboy/rove-daemon/daemon/contracts"
import {
  dueQuotaResumes,
  exhaustedResetAtMs,
  quotaResumeContinuePrompt,
  scheduleQuotaResume,
  startQuotaResumeRunner,
} from "@sma1lboy/rove-daemon/daemon/quota-resume"
import type { QuotaUsageCache } from "@sma1lboy/rove-daemon/daemon/quota-usage-cache"
import type { DaemonRuntimeAdapter } from "@sma1lboy/rove-daemon/daemon/runtime"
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
})
