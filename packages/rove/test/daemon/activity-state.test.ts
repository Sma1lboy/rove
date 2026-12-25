import { WAITING_FAST_MS } from "@sma1lboy/rove-daemon/daemon/activity/activity-readers.ts"
import { DaemonActivityRegistry } from "@sma1lboy/rove-daemon/daemon/activity/activity-registry.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { afterEach, describe, expect, it, vi } from "vitest"

const TTL_MS = 30

function engineStates<T>(bus: DaemonEventBus): () => T[] {
  const events: { channel: string; payload: unknown }[] = []
  bus.onPublish((event) => events.push(event))
  return () => events.filter((e) => e.channel === "engine-state").map((e) => e.payload as T)
}

describe("daemon activity state", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it.each([
    [
      "turn-complete",
      ["running", "turn_complete"],
      (r: DaemonActivityRegistry) => {
        r.report("task-1", "turn-start")
        r.report("task-1", "turn-complete")
      },
    ],
    [
      "permission_needed",
      ["permission_needed"],
      (r: DaemonActivityRegistry) => {
        r.report("task-1", "awaiting-input", { waiting: "permission" })
      },
    ],
  ] as const)("keeps %s visible instead of lapsing it to idle after the TTL", async (_name, expected, drive) => {
    vi.useFakeTimers()
    const bus = new DaemonEventBus()
    const published = engineStates<{ state: string }>(bus)
    const registry = new DaemonActivityRegistry(
      bus,
      TTL_MS,
      () => Date.now(),
      () => Promise.resolve({ mtimeMs: 0 }),
    )

    drive(registry)
    await vi.advanceTimersByTimeAsync(TTL_MS * 10)

    expect(published().map((p) => p.state)).toEqual(expected)
    registry.close()
  })

  it("keeps error / rate_limited sticky — no lapse timer armed for either", () => {
    const bus = new DaemonEventBus()
    const registry = new DaemonActivityRegistry(
      bus,
      TTL_MS,
      () => Date.now(),
      () => Promise.resolve({ mtimeMs: 0 }),
    )

    registry.report("task-err", "turn-failed", { failure: "other" })
    registry.report("task-rl", "turn-failed", { failure: "rate_limit" })

    expect(registry.replaySnapshot().map((p) => [p.taskId, p.state])).toEqual([
      ["task-err", "error"],
      ["task-rl", "rate_limited"],
    ])
    registry.close()
  })

  it("a Stop on a COLD registry completes the turn — it outlived a daemon restart", () => {
    const bus = new DaemonEventBus()
    const registry = new DaemonActivityRegistry(bus, 1_000)
    const published = engineStates<{ taskId: string; state: string }>(bus)
    let seen = 0
    const fresh = () => published().slice(seen)

    registry.report("task-cold", "turn-complete")
    expect(published()).toMatchObject([{ taskId: "task-cold", state: "turn_complete" }])

    registry.report("task-warm", "session-start")
    seen = published().length
    registry.report("task-warm", "turn-complete")
    expect(fresh()).toMatchObject([{ taskId: "task-warm", state: "idle" }])

    registry.close()
  })

  it("turn-interrupted lands the state back on idle", () => {
    const bus = new DaemonEventBus()
    const registry = new DaemonActivityRegistry(bus, 1_000)

    registry.report("task-1", "turn-start")
    expect(registry.replaySnapshot().map((p) => p.state)).toEqual(["running"])

    registry.report("task-1", "turn-interrupted")
    expect(registry.replaySnapshot()).toEqual([])

    registry.close()
  })

  it("tracks tabId-carrying reports per tab: publish, replay, session-end + clearTask cleanup", () => {
    const bus = new DaemonEventBus()
    const registry = new DaemonActivityRegistry(bus, 1_000)
    const all = engineStates<{ taskId: string; tabId?: string; state: string }>(bus)
    let seen = 0
    const published = () =>
      all()
        .slice(seen)
        .map((p) => ({ taskId: p.taskId, tabId: p.tabId, state: p.state }))

    registry.report("task-1", "awaiting-input", { waiting: "input" }, "tab-2")
    expect(published()).toEqual([
      { taskId: "task-1", tabId: "tab-2", state: "permission_needed" },
      { taskId: "task-1", tabId: undefined, state: "permission_needed" },
    ])
    expect(registry.replaySnapshot().map((p) => [p.taskId, p.tabId, p.state])).toEqual([
      ["task-1", undefined, "permission_needed"],
      ["task-1", "tab-2", "permission_needed"],
    ])

    registry.report("task-1", "session-end", undefined, "tab-2")
    expect(registry.replaySnapshot()).toEqual([])

    registry.report("task-1", "turn-start", undefined, "tab-3")
    registry.report("task-1", "turn-complete", undefined, "tab-3")
    seen = all().length
    registry.clearTask("task-1")
    expect(published()).toEqual([
      { taskId: "task-1", tabId: "tab-3", state: "idle" },
      { taskId: "task-1", tabId: undefined, state: "idle" },
    ])

    registry.close()
  })

  it("stores the reporting session's identity, carries it forward, and replays it", () => {
    const bus = new DaemonEventBus()
    const registry = new DaemonActivityRegistry(bus, 1_000)
    const all = engineStates<{ state: string; sessionId?: string; transcriptPath?: string }>(bus)
    const published = () =>
      all().map((p) => ({ state: p.state, sessionId: p.sessionId, transcriptPath: p.transcriptPath }))

    registry.report("task-1", "turn-start", undefined, "tab-1", {
      id: "sess-abc",
      transcriptPath: "/tmp/sess-abc.jsonl",
    })
    expect(published()[0]).toEqual({ state: "running", sessionId: "sess-abc", transcriptPath: "/tmp/sess-abc.jsonl" })

    registry.report("task-1", "turn-complete", undefined, "tab-1")
    expect(published()[2]).toEqual({
      state: "turn_complete",
      sessionId: "sess-abc",
      transcriptPath: "/tmp/sess-abc.jsonl",
    })

    expect(registry.replaySnapshot().map((p) => (p as { sessionId?: string }).sessionId)).toEqual([
      "sess-abc",
      "sess-abc",
    ])

    registry.close()
  })

  it("a session-less event on a NEW tab does not inherit another tab's session", () => {
    const bus = new DaemonEventBus()
    const registry = new DaemonActivityRegistry(bus, 1_000)
    const published = engineStates<{ tabId?: string; sessionId?: string }>(bus)

    registry.report("task-1", "session-start", undefined, "tab-a", {
      id: "claude-sess",
    })
    registry.report("task-1", "session-start", undefined, "tab-b")

    const last = published()
      .filter((p) => p.tabId)
      .at(-1)
    expect(last?.tabId).toBe("tab-b")
    expect(last?.sessionId).toBeUndefined()
    registry.close()
  })
})

describe("activity readers", () => {
  function world() {
    let now = 1_000
    const registry = new DaemonActivityRegistry(new DaemonEventBus(), 60_000, () => now)
    return {
      registry,
      tick(ms: number) {
        now += ms
      },
    }
  }

  it("a task waiting for the user counts as changing for two minutes, and after that only while it is open", () => {
    const { registry, tick } = world()
    for (const id of ["done", "asks", "busy"]) {
      registry.report(id, "turn-start", undefined, "tab-1", { id: `s-${id}`, transcriptPath: `/${id}` }, "claude")
    }
    registry.report("done", "turn-complete", undefined, "tab-1")
    registry.report("asks", "awaiting-input", undefined, "tab-1")
    const nobody = () => false

    expect(registry.changingTaskIds(nobody).sort()).toEqual(["asks", "busy", "done"])
    tick(WAITING_FAST_MS)
    registry.report("busy", "turn-start", undefined, "tab-1")
    expect(registry.changingTaskIds(nobody)).toEqual(["busy"])
    expect(registry.changingTaskIds((taskId) => taskId === "done").sort()).toEqual(["busy", "done"])
    registry.close()
  })

  it("a task whose only tab was observed idle is not a working task", () => {
    const { registry, tick } = world()
    registry.report("quiet", "turn-start", undefined, "tab-1", { id: "s1", transcriptPath: "/s1" }, "claude")
    registry.report("busy", "turn-start", undefined, "tab-1", { id: "s2", transcriptPath: "/s2" }, "claude")
    tick(5_000)
    expect(registry.observeTab("quiet", "tab-1", "rest", { correctHookRunningAfterMs: 1_000 })).toBe(
      "corrected-hook-running",
    )

    expect(registry.workingTaskIds()).toEqual(["busy"])
    expect(registry.replaySnapshot().filter((p) => p.taskId === "quiet")).toMatchObject([
      { tabId: "tab-1", state: "idle" },
    ])
    registry.close()
  })

  it("liveSessions keeps an idle tab holding a session, and skips a tab without one", () => {
    const { registry, tick } = world()
    registry.report("t", "turn-start", undefined, "with-session", { id: "s1", transcriptPath: "/s1" }, "claude")
    registry.report("t", "turn-start", undefined, "no-session")
    tick(5_000)
    registry.observeTab("t", "with-session", "rest", { correctHookRunningAfterMs: 1_000 })

    expect(registry.liveSessions()).toMatchObject([{ tabId: "with-session", state: "idle", sessionId: "s1" }])
    registry.close()
  })
})
