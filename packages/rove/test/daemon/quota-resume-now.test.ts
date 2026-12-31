import { mkdtempSync } from "node:fs"
import { rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type {
  DaemonTask,
  EngineActivityDetail,
  TaskActivityState,
} from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import {
  type DaemonHandlerContext,
  createDaemonHandlerRegistry,
  dispatchDaemonRequest,
} from "@sma1lboy/rove-daemon/daemon/handlers/handlers.ts"
import { runnabilityDepsOf } from "@sma1lboy/rove-daemon/daemon/handlers/session/handlers-runnability.ts"
import { startQuotaResumeRunner } from "@sma1lboy/rove-daemon/daemon/quota/quota-resume.ts"
import { evaluateRunnability } from "@sma1lboy/rove-daemon/daemon/quota/runnability.ts"
import { DeliveriesStore } from "@sma1lboy/rove-daemon/daemon/stores/deliveries-store.ts"
import { GatesStore } from "@sma1lboy/rove-daemon/daemon/stores/gates-store.ts"
import { afterEach, describe, expect, it, vi } from "vitest"
import { NOW, REPO } from "./automation-runner-fixtures.ts"

const delivered = { outcome: "delivered", tabId: "tab-1" } as const
const FUTURE = new Date(NOW + 3_600_000).toISOString()

function task(id: string, overrides: Partial<DaemonTask> = {}): DaemonTask {
  return {
    id,
    title: id,
    repo: REPO,
    worktreePath: `${REPO}/${id}`,
    kind: "task",
    status: "in_progress",
    branch: `feat/${id}`,
    vendor: "claude",
    createdAt: new Date(NOW).toISOString(),
    updatedAt: new Date(NOW).toISOString(),
    ...overrides,
  } satisfies DaemonTask
}

describe("task.resumeQuota", () => {
  const dirs: string[] = []
  afterEach(async () => {
    for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
  })

  async function setup(
    tasks: DaemonTask[],
    activity: Record<string, { state: TaskActivityState; detail?: EngineActivityDetail }>,
  ) {
    const dir = mkdtempSync(join(tmpdir(), "rove-quota-now-"))
    dirs.push(dir)
    const deliveries = new DeliveriesStore(join(dir, "deliveries.json"), () => NOW)
    await deliveries.init()
    const gates = new GatesStore(join(dir, "gates.json"), () => new Date(NOW))
    await gates.init()
    const byId = new Map(tasks.map((t) => [t.id, t]))
    const typedInto: string[] = []
    const ctx = {
      orch: {
        listTasks: () => [...byId.values()],
        getTask: (id: string) => byId.get(id),
        setQuotaResume: vi.fn(async (id: string, state: DaemonTask["quotaResume"] | null) => {
          const t = byId.get(id)
          if (t) byId.set(id, { ...t, quotaResume: state ?? undefined })
        }),
      },
      activity: { entryOf: (taskId: string) => activity[taskId] },
      gates,
      deliveries,
      quotaUsage: { peek: () => ({ windows: [{ percent: 100, resetsAt: Date.parse(FUTURE) }] }) },
      runtime: {
        defaultTaskVendor: "claude",
        deliverPromptToLiveEngineDetailed: async (target: { id: string }) => {
          typedInto.push(target.id)
          return delivered
        },
      },
      daemon: { socketPath: "/nowhere" },
      inbox: { snapshot: () => [], recordInterrupted: vi.fn(async () => {}) },
    } as unknown as DaemonHandlerContext
    const registry = createDaemonHandlerRegistry()
    const rpc = (payload: Record<string, unknown> = {}) =>
      dispatchDaemonRequest(registry, "task.resumeQuota", payload, ctx) as Promise<{
        results: { taskId: string; status: string; reason?: string }[]
      }>
    return { rpc, ctx, deliveries, gates, typedInto, task: (id: string) => byId.get(id) }
  }

  const limited = { state: "rate_limited" as const, detail: { failure: "rate_limit" } as EngineActivityDetail }

  it("continues every task waiting on its quota now, and leaves billing stops and idle tasks alone", async () => {
    const h = await setup(
      [
        task("armed", { quotaResume: { resumeAt: FUTURE, requestedAt: new Date(NOW).toISOString() } }),
        task("unknown-reset"),
        task("billing"),
        task("idle"),
      ],
      {
        armed: limited,
        "unknown-reset": limited,
        billing: { state: "rate_limited", detail: { failure: "billing" } as EngineActivityDetail },
        idle: { state: "idle" },
      },
    )
    const { results } = await h.rpc()
    expect(results).toEqual([
      { taskId: "armed", status: "resumed" },
      { taskId: "unknown-reset", status: "resumed" },
    ])
    expect(h.typedInto).toEqual(["armed", "unknown-reset"])
    expect(h.task("armed")?.quotaResume).toBeUndefined()
  })

  it("declines a task awaiting its owner instead of typing into it", async () => {
    const h = await setup([task("gated")], { gated: limited })
    await h.gates.raise({ taskId: "gated", question: "Ship it?" })
    const { results } = await h.rpc({ taskId: "gated" })
    expect(results).toEqual([{ taskId: "gated", status: "declined", reason: "awaiting-owner" }])
    expect(h.typedInto).toEqual([])
  })

  it("admits only one overlapping resume while activity still says rate limited", async () => {
    const h = await setup(
      [task("limited", { quotaResume: { resumeAt: FUTURE, requestedAt: new Date(NOW).toISOString() } })],
      { limited },
    )
    const pending = Promise.withResolvers<typeof delivered>()
    h.ctx.runtime.deliverPromptToLiveEngineDetailed = async (target) => {
      h.typedInto.push(target.id)
      return pending.promise
    }
    const first = h.rpc()
    await vi.waitFor(() => expect(h.typedInto).toEqual(["limited"]))
    const second = h.rpc()
    await Promise.resolve()
    pending.resolve(delivered)
    expect((await first).results).toEqual([{ taskId: "limited", status: "resumed" }])
    expect((await second).results).toEqual([{ taskId: "limited", status: "declined", reason: "busy" }])
    expect(h.typedInto).toEqual(["limited"])
  })

  it.each(["timer", "manual"])("excludes overlapping timer/manual delivery when %s starts first", async (first) => {
    const h = await setup(
      [
        task("limited", {
          quotaResume: { resumeAt: new Date(NOW).toISOString(), requestedAt: new Date(NOW).toISOString() },
        }),
      ],
      { limited },
    )
    const pending = Promise.withResolvers<typeof delivered>()
    h.ctx.runtime.deliverPromptToLiveEngineDetailed = async (target) => {
      h.typedInto.push(target.id)
      return pending.promise
    }
    vi.useFakeTimers()
    const stop = startQuotaResumeRunner(
      { orch: h.ctx.orch, runtime: h.ctx.runtime, now: () => NOW, claims: h.deliveries.claims },
      5,
    )
    try {
      const manual = first === "manual" ? h.rpc() : undefined
      await vi.advanceTimersByTimeAsync(5)
      if (first === "timer") {
        expect((await h.rpc()).results).toEqual([{ taskId: "limited", status: "declined", reason: "busy" }])
      }
      expect(h.typedInto).toEqual(["limited"])
      expect(evaluateRunnability(runnabilityDepsOf(h.ctx), "limited", null, { ignore: ["quota"] })).toMatchObject({
        run: false,
        reason: "busy",
      })
      pending.resolve(delivered)
      await manual
    } finally {
      pending.resolve(delivered)
      await stop()
      vi.useRealTimers()
    }
  })

  it.each(["clear", "throw", "not-delivered"])("releases admission after %s fails", async (failure) => {
    const h = await setup([task("limited")], { limited })
    if (failure === "clear") vi.mocked(h.ctx.orch.setQuotaResume).mockRejectedValueOnce(new Error("disk failed"))
    h.ctx.runtime.deliverPromptToLiveEngineDetailed = async () => {
      if (failure === "throw") throw new Error("delivery failed")
      return { outcome: "no-session" }
    }
    await h.rpc()
    expect(h.deliveries.claims.isClaimed("limited", null)).toBe(false)
    h.ctx.runtime.deliverPromptToLiveEngineDetailed = async () => delivered
    expect((await h.rpc()).results).toEqual([{ taskId: "limited", status: "resumed" }])
  })

  it("honors an existing send claim on an exact tab", async () => {
    const h = await setup([task("limited")], { limited })
    const claim = h.deliveries.claims.claim("limited", "tab-1")
    expect((await h.rpc()).results).toEqual([{ taskId: "limited", status: "declined", reason: "busy" }])
    expect(h.typedInto).toEqual([])
    h.deliveries.claims.release(claim, false)
    expect((await h.rpc()).results).toEqual([{ taskId: "limited", status: "resumed" }])
  })

  it("returns nothing for a named task that is not rate-limited", async () => {
    const h = await setup([task("busy")], { busy: { state: "running" } })
    expect((await h.rpc({ taskId: "busy" })).results).toEqual([])
    expect(h.typedInto).toEqual([])
  })
})
