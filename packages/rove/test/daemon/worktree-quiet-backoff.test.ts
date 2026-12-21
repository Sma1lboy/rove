import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { WorktreeChangesCollector } from "@sma1lboy/rove-daemon/daemon/worktree/worktree-changes-collector.ts"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

function task(id: string): Task {
  return {
    id: toTaskId(id),
    title: id,
    repo: "/repo",
    branch: id,
    worktreePath: `/wt/${id}`,
    status: "backlog",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  } as Task
}

const FAST = { timeoutMs: 1_000, slowRetryMs: 1_000, minIntervalMs: 0, durationFactor: 0 }
const QUIET_MS = 10_000
const QUIET_MAX_MS = 40_000

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}

interface HarnessOptions {
  readonly probe: () => string | null
  readonly activeTaskIds?: () => string[]
  readonly tasks?: Task[]
}

function harness(opts: HarnessOptions) {
  const runs = new Map<string, number>()
  const collector = new WorktreeChangesCollector({ listTasks: () => opts.tasks ?? [task("a")] }, new DaemonEventBus(), {
    cadence: FAST,
    publishDelayMs: 0,
    quietIntervalMs: QUIET_MS,
    quietMaxMs: QUIET_MAX_MS,
    probe: opts.probe,
    ...(opts.activeTaskIds ? { activeTaskIds: opts.activeTaskIds } : {}),
    run: async (path) => {
      runs.set(path, (runs.get(path) ?? 0) + 1)
      return { added: 1, deleted: 0 }
    },
  })
  const tickAt = async (at: number): Promise<void> => {
    vi.setSystemTime(at)
    collector.tick()
    await settle()
  }
  return { runs: (path = "/wt/a") => runs.get(path) ?? 0, tickAt }
}

describe("worktree-changes quiet backoff", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(0)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  test("an unchanged fingerprint stops the spawns until the safety poll is due", async () => {
    const h = harness({ probe: () => "same" })

    await h.tickAt(0)
    expect(h.runs()).toBe(1)

    for (let t = 1_000; t <= 9_000; t += 1_000) await h.tickAt(t)
    expect(h.runs()).toBe(1)

    await h.tickAt(QUIET_MS + 1)
    expect(h.runs()).toBe(2)
  })

  test("a moved fingerprint polls on the very next tick", async () => {
    let fingerprint = "v1"
    const h = harness({ probe: () => fingerprint })

    await h.tickAt(0)
    await h.tickAt(1_000)
    expect(h.runs()).toBe(1)

    fingerprint = "v2"
    await h.tickAt(2_000)
    expect(h.runs()).toBe(2)
  })

  test("a path with no fingerprint (not a git checkout) waits out the quiet interval too", async () => {
    const h = harness({ probe: () => null })

    for (let t = 0; t <= 9_000; t += 1_000) await h.tickAt(t)
    expect(h.runs()).toBe(1)
    await h.tickAt(QUIET_MS + 1)
    expect(h.runs()).toBe(2)
  })

  test("each unchanged result doubles the quiet interval up to the cap", async () => {
    const h = harness({ probe: () => "same" })
    const startsAt: number[] = []
    let last = 0
    for (let t = 0; t <= 120_000; t += 1_000) {
      await h.tickAt(t)
      if (h.runs() > last) startsAt.push(t)
      last = h.runs()
    }
    expect(startsAt).toEqual([0, 10_000, 20_000, 40_000, 80_000, 120_000])
  })

  test("an active task in ANOTHER worktree does not exempt this one", async () => {
    const h = harness({ probe: () => "same", activeTaskIds: () => ["b"], tasks: [task("a"), task("b")] })

    for (let t = 0; t <= 9_000; t += 1_000) await h.tickAt(t)
    expect(h.runs("/wt/a")).toBe(1)
    expect(h.runs("/wt/b")).toBe(2)
  })

  test("a session going idle re-reads its worktree on the next tick", async () => {
    let working = ["a"]
    const h = harness({ probe: () => "same", activeTaskIds: () => working })

    await h.tickAt(0)
    await h.tickAt(1_000)
    expect(h.runs()).toBe(1)
    working = []
    await h.tickAt(2_000)
    expect(h.runs()).toBe(2)
    await h.tickAt(3_000)
    expect(h.runs()).toBe(2)
  })
})
