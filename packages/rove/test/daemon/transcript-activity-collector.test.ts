import {
  type HistoryDeps as CodexHistoryDeps,
  findLatestRolloutForWorktree,
  latestTranscriptMtimeForWorktree,
} from "@sma1lboy/rove-core/engine/adapters/codex-local/history.ts"
import { CodexTurnDetector } from "@sma1lboy/rove-core/engine/hooks/turn-detector.ts"
import { type Task, type VendorId, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import {
  TranscriptActivityCollector,
  type TranscriptActivityEntry,
  runTranscriptActivity,
  trackedWorktrees,
} from "@sma1lboy/rove-daemon/daemon/activity/transcript-activity-collector.ts"
import type { TranscriptActivityPayload } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { describe, expect, test } from "vitest"

function task(over: Omit<Partial<Task>, "id"> & { id: string }): Task {
  const { id, ...rest } = over
  return {
    id: toTaskId(id),
    title: id,
    repo: "/repo",
    branch: id,
    worktreePath: `/wt/${id}`,
    vendor: "claude",
    status: "backlog",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...rest,
  } as Task
}

const FAST = { timeoutMs: 1_000, slowRetryMs: 1_000, minIntervalMs: 0, durationFactor: 0 }

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}

function harness(initialTasks: Task[], facts: Record<string, TranscriptActivityEntry>) {
  let tasks = initialTasks
  const bus = new DaemonEventBus()
  const published: TranscriptActivityPayload[] = []
  bus.onPublish((event) => {
    if (event.channel === "transcript.activity") published.push(event.payload as TranscriptActivityPayload)
  })
  const runs: Array<{ path: string; vendor: VendorId }> = []
  const collector = new TranscriptActivityCollector({ listTasks: () => tasks }, bus, {
    cadence: FAST,
    defaultVendor: "claude",
    run: async (worktreePath, vendor) => {
      runs.push({ path: worktreePath, vendor })
      const value = facts[worktreePath]
      if (!value) throw new Error("transcript probe failed")
      return value
    },
  })
  const setTasks = (next: Task[]): void => {
    tasks = next
  }
  return { collector, published, runs, facts, setTasks }
}

const entry = (mtimeMs: number, completionId: string | null = null, completionAt = 0): TranscriptActivityEntry => ({
  mtimeMs,
  completionId,
  completionAt,
})

describe("trackedWorktrees", () => {
  test("excludes remote/empty, dedupes shared paths, carries the vendor", () => {
    const tasks = [
      task({ id: "a", vendor: "codex" }),
      task({ id: "remote", repo: "ssh://dev@build-box", worktreePath: "/remote/wt/remote" }),
      task({ id: "backlog", worktreePath: "" }),
      task({ id: "main1", kind: "dir", repo: "/repo", worktreePath: "/repo", vendor: "claude" }),
      task({ id: "main2", kind: "dir", repo: "/repo", worktreePath: "/repo", vendor: "codex" }),
    ]
    const map = trackedWorktrees(tasks, "claude")
    expect([...map.keys()].sort()).toEqual(["/repo", "/wt/a"])
    expect(map.get("/wt/a")).toBe("codex")
    expect(map.get("/repo")).toBe("claude")
  })

  test("a directory's owner picks its vendor, not whichever child is listed first", () => {
    const owner = task({ id: "owner", worktreePath: "/wt/shared", vendor: "claude" })
    const child = task({ id: "child", worktreePath: "/wt/shared", vendor: "codex", sharesWorkspaceOf: owner.id })
    expect(trackedWorktrees([child, owner], "claude").get("/wt/shared")).toBe("claude")
  })
})

describe("TranscriptActivityCollector", () => {
  test("collects local worktrees, passes the vendor, publishes the full map", async () => {
    const { collector, published, runs } = harness([task({ id: "a", vendor: "codex" })], {
      "/wt/a": entry(100, "c1", 99),
    })
    collector.tick()
    await settle()
    expect(runs).toEqual([{ path: "/wt/a", vendor: "codex" }])
    expect(published.at(-1)).toEqual({ activity: { "/wt/a": { mtimeMs: 100, completionId: "c1", completionAt: 99 } } })
  })

  test("publishes only when the facts actually changed", async () => {
    const { collector, published, facts } = harness([task({ id: "a" })], { "/wt/a": entry(10, null, 0) })
    collector.tick()
    await settle()
    expect(published.length).toBe(1)

    collector.tick()
    await settle()
    expect(published.length).toBe(1)

    facts["/wt/a"] = entry(20, "c1", 18)
    collector.tick()
    await settle()
    expect(published.length).toBe(2)
    expect(published.at(-1)).toEqual({ activity: { "/wt/a": { mtimeMs: 20, completionId: "c1", completionAt: 18 } } })
  })

  test("a failing probe keeps the last published value (never errors, never publishes garbage)", async () => {
    const { collector, published, facts } = harness([task({ id: "a" })], { "/wt/a": entry(10, "c1", 9) })
    collector.tick()
    await settle()
    expect(published.length).toBe(1)

    facts["/wt/a"] = undefined as unknown as TranscriptActivityEntry
    collector.tick()
    await settle()
    expect(published.length).toBe(1)
  })

  test("drops a deleted task's entry from the published map", async () => {
    const { collector, published, setTasks } = harness([task({ id: "a" }), task({ id: "b" })], {
      "/wt/a": entry(1, "ca", 1),
      "/wt/b": entry(2, "cb", 2),
    })
    collector.tick()
    await settle()
    expect(Object.keys(published.at(-1)?.activity ?? {}).sort()).toEqual(["/wt/a", "/wt/b"])

    setTasks([task({ id: "a" })])
    collector.tick()
    await settle()
    expect(published.at(-1)).toEqual({ activity: { "/wt/a": { mtimeMs: 1, completionId: "ca", completionAt: 1 } } })
  })

  test("dedupes in-flight probes — a tick landing mid-probe starts nothing", async () => {
    let release: ((v: TranscriptActivityEntry) => void) | undefined
    const bus = new DaemonEventBus()
    const runs: string[] = []
    const collector = new TranscriptActivityCollector({ listTasks: () => [task({ id: "a" })] }, bus, {
      cadence: FAST,
      defaultVendor: "claude",
      run: (worktreePath) => {
        runs.push(worktreePath)
        return new Promise((r) => {
          release = r
        })
      },
    })
    collector.tick()
    collector.tick()
    collector.tick()
    expect(runs).toEqual(["/wt/a"])
    release?.(entry(0))
    await settle()
  })

  test("a probe completing after its task was pruned does not resurrect the entry", async () => {
    let release: ((v: TranscriptActivityEntry) => void) | undefined
    const tasks = { current: [task({ id: "a" })] }
    const bus = new DaemonEventBus()
    const published: TranscriptActivityPayload[] = []
    bus.onPublish((event) => published.push(event.payload as TranscriptActivityPayload))
    const collector = new TranscriptActivityCollector({ listTasks: () => tasks.current }, bus, {
      cadence: FAST,
      defaultVendor: "claude",
      run: () =>
        new Promise((r) => {
          release = r
        }),
    })
    collector.tick()
    tasks.current = []
    collector.tick()
    release?.(entry(50, "c", 50))
    await settle()
    expect(published).toEqual([])
  })

  test("pauses entirely while hasSubscribers is false, resumes when true", async () => {
    let subscribed = false
    const bus = new DaemonEventBus()
    const published: TranscriptActivityPayload[] = []
    bus.onPublish((event) => published.push(event.payload as TranscriptActivityPayload))
    const runs: string[] = []
    const collector = new TranscriptActivityCollector({ listTasks: () => [task({ id: "a" })] }, bus, {
      cadence: FAST,
      defaultVendor: "claude",
      hasSubscribers: () => subscribed,
      run: async (worktreePath) => {
        runs.push(worktreePath)
        return entry(7, "c", 7)
      },
    })

    collector.tick()
    await settle()
    expect(runs).toEqual([])
    expect(published).toEqual([])

    subscribed = true
    collector.tick()
    await settle()
    expect(runs).toEqual(["/wt/a"])
    expect(published.at(-1)).toEqual({ activity: { "/wt/a": { mtimeMs: 7, completionId: "c", completionAt: 7 } } })
  })
})

describe("runTranscriptActivity — single codex tree walk", () => {
  const WT = "/wt"
  const ROLLOUT = "rollout-2026-05-29T02-00-00-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb.jsonl"
  const RAW = JSON.stringify({ type: "turn.completed", timestamp: "2026-05-29T02:00:03.000Z", usage: {} })

  function countingDeps() {
    const counts = { readdir: 0, readFile: 0, stat: 0, treeReaddir: 0 }
    const deps: CodexHistoryDeps = {
      sessionsDir: () => "/sessions",
      readdir: async (p) => {
        counts.readdir++
        if (p === "/sessions") return ["2026"]
        if (p === "/sessions/2026") return ["05"]
        if (p === "/sessions/2026/05") return ["29"]
        if (p === "/sessions/2026/05/29") {
          counts.treeReaddir++
          return [ROLLOUT]
        }
        return []
      },
      readFile: async () => {
        counts.readFile++
        return `${JSON.stringify({ type: "session_meta", payload: { cwd: WT } })}\n${RAW}`
      },
      stat: async () => {
        counts.stat++
        return { mtimeMs: 2000 }
      },
    }
    const detector = new CodexTurnDetector({
      findLatestRollout: (wt) => findLatestRolloutForWorktree(wt, deps),
      readFile: (p) => deps.readFile(p),
    })
    return { deps, counts, detector }
  }

  test("probes the date-tree once and returns byte-identical facts to the old two-walk path", async () => {
    const oldSide = countingDeps()
    const oldMtime = await latestTranscriptMtimeForWorktree(WT, oldSide.deps)
    const oldMarker = await oldSide.detector.latestCompletion(WT)
    const expected: TranscriptActivityEntry = {
      mtimeMs: oldMtime,
      completionId: oldMarker?.id ?? null,
      completionAt: oldMarker?.timestampMs ?? 0,
    }
    expect(oldSide.counts.treeReaddir).toBe(2)

    const newSide = countingDeps()
    const got = await runTranscriptActivity(WT, "codex", newSide.detector, new AbortController().signal)

    expect(got).toEqual(expected)
    expect(newSide.counts.treeReaddir).toBe(1)
    expect(newSide.counts.stat).toBe(oldSide.counts.stat / 2)
  })
})

describe("TranscriptActivityCollector read concurrency", () => {
  test("never probes more than maxInFlight worktrees at once, and still reaches every one", async () => {
    const tasks = Array.from({ length: 20 }, (_, i) => task({ id: `t${i}` }))
    let active = 0
    let peak = 0
    const seen = new Set<string>()
    const collector = new TranscriptActivityCollector({ listTasks: () => tasks }, new DaemonEventBus(), {
      cadence: { ...FAST, minIntervalMs: 60_000 },
      defaultVendor: "claude",
      maxInFlight: 3,
      run: async (path) => {
        active++
        peak = Math.max(peak, active)
        await settle()
        active--
        seen.add(path)
        return entry(1)
      },
    })
    collector.tick()
    for (let i = 0; i < 40 && seen.size < tasks.length; i++) await settle()
    collector.stop()
    expect(peak).toBe(3)
    expect(seen.size).toBe(tasks.length)
  })
})
