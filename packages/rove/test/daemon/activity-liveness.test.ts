import type { TaskActivityState } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import { CodexTurnDetector } from "@sma1lboy/rove-core/engine/hooks/turn-detector.ts"
import { readActivityLiveness } from "@sma1lboy/rove-daemon/daemon/activity/activity-liveness.ts"
import {
  type ActivityLivenessProbe,
  DaemonActivityRegistry,
  type EngineStatePayload,
  MAX_UNKNOWN_REARMS,
} from "@sma1lboy/rove-daemon/daemon/activity/activity-registry.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const TTL = 1_000

describe("activity registry liveness watchdog", () => {
  let bus: DaemonEventBus
  let states: Record<string, TaskActivityState[]>
  let registry: DaemonActivityRegistry | null

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(0)
    bus = new DaemonEventBus()
    states = {}
    bus.onPublish((event) => {
      if (event.channel !== "engine-state") return
      const payload = event.payload as EngineStatePayload
      const seen = states[payload.taskId] ?? []
      seen.push(payload.state)
      states[payload.taskId] = seen
    })
    registry = null
  })

  afterEach(() => {
    registry?.close()
    vi.useRealTimers()
  })

  it("re-arms (does not idle) a running turn whose transcript keeps advancing", async () => {
    const probe: ActivityLivenessProbe = vi.fn(() => Promise.resolve({ mtimeMs: Date.now() }))
    registry = new DaemonActivityRegistry(bus, TTL, () => Date.now(), probe)

    registry.report("t", "turn-start")
    expect(states.t).toEqual(["running"])

    await vi.advanceTimersByTimeAsync(TTL)
    await vi.advanceTimersByTimeAsync(TTL)
    await vi.advanceTimersByTimeAsync(TTL)

    expect(states.t).toEqual(["running"])
    expect(probe).toHaveBeenCalledTimes(3)
  })

  it("idles a turn whose transcript kept advancing but ALREADY completed", async () => {
    const probe: ActivityLivenessProbe = vi.fn(() => Promise.resolve({ mtimeMs: Date.now(), completedAt: Date.now() }))
    registry = new DaemonActivityRegistry(bus, TTL, () => Date.now(), probe)

    registry.report("t", "turn-start")
    expect(states.t).toEqual(["running"])

    await vi.advanceTimersByTimeAsync(TTL)

    expect(states.t).toEqual(["running", "idle"])
    await vi.advanceTimersByTimeAsync(TTL * 2)
    expect(states.t).toEqual(["running", "idle"])
  })

  it("keeps a long turn lit when the completion predates it (stale marker)", async () => {
    const startedAt = Date.now()
    const probe: ActivityLivenessProbe = vi.fn(() =>
      Promise.resolve({ mtimeMs: Date.now(), completedAt: startedAt - 1 }),
    )
    registry = new DaemonActivityRegistry(bus, TTL, () => Date.now(), probe)

    registry.report("t", "turn-start")
    await vi.advanceTimersByTimeAsync(TTL)
    await vi.advanceTimersByTimeAsync(TTL)

    expect(states.t).toEqual(["running"])
  })

  it("probes with the policed entry's OWN session transcript (not just task+vendor)", async () => {
    const probe: ActivityLivenessProbe = vi.fn(() => Promise.resolve({ mtimeMs: Date.now() }))
    registry = new DaemonActivityRegistry(bus, TTL, () => Date.now(), probe)

    registry.report("t", "turn-start", undefined, "tab-1", { id: "s1", transcriptPath: "/tp/s1.jsonl" }, "claude")
    await vi.advanceTimersByTimeAsync(TTL)

    expect(probe).toHaveBeenCalledWith("t", "claude", "/tp/s1.jsonl")
    expect(vi.mocked(probe).mock.calls.every((call) => call[2] === "/tp/s1.jsonl")).toBe(true)
  })

  it("lapses to idle when the transcript has not advanced within the window", async () => {
    const probe: ActivityLivenessProbe = vi.fn(() => Promise.resolve({ mtimeMs: 0 }))
    registry = new DaemonActivityRegistry(bus, TTL, () => Date.now(), probe)

    registry.report("t", "turn-start")
    await vi.advanceTimersByTimeAsync(TTL)

    expect(states.t).toEqual(["running", "idle"])
    expect(probe).toHaveBeenCalledTimes(1)
  })

  it("cancels a pending rescheduled lapse when a later report arrives", async () => {
    let alive = true
    const probe: ActivityLivenessProbe = vi.fn(() => Promise.resolve(alive ? { mtimeMs: Date.now() } : { mtimeMs: 0 }))
    registry = new DaemonActivityRegistry(bus, TTL, () => Date.now(), probe)

    registry.report("t", "turn-start")
    await vi.advanceTimersByTimeAsync(TTL)
    expect(vi.getTimerCount()).toBe(1)

    registry.report("t", "turn-start")
    expect(vi.getTimerCount()).toBe(1)

    alive = false
    await vi.advanceTimersByTimeAsync(TTL)
    expect(states.t).toEqual(["running", "running", "idle"])
  })

  it("passes the REPORTING engine's vendor to the probe (custom wrapper ids)", async () => {
    const probe: ActivityLivenessProbe = vi.fn(() => Promise.resolve({ mtimeMs: Date.now() }))
    registry = new DaemonActivityRegistry(bus, TTL, () => Date.now(), probe)

    registry.report("t", "turn-start", undefined, "tab-1", undefined, "claude")
    await vi.advanceTimersByTimeAsync(TTL)

    expect(probe).toHaveBeenCalledWith("t", "claude", undefined)
    registry.report("t", "turn-start", undefined, "tab-1")
    await vi.advanceTimersByTimeAsync(TTL)
    expect(probe).toHaveBeenLastCalledWith("t", "claude", undefined)
  })

  it("falls back to lapsing when the probe throws (no crash)", async () => {
    const probe: ActivityLivenessProbe = vi.fn(() => Promise.reject(new Error("fs boom")))
    registry = new DaemonActivityRegistry(bus, TTL, () => Date.now(), probe)

    registry.report("t", "turn-start")
    await vi.advanceTimersByTimeAsync(TTL)

    expect(states.t).toEqual(["running", "idle"])
    expect(probe).toHaveBeenCalledTimes(1)
  })

  it("lapses a silent per-tab entry and publishes a tabId-scoped idle", async () => {
    const probe: ActivityLivenessProbe = vi.fn(() => Promise.resolve({ mtimeMs: 0 }))
    registry = new DaemonActivityRegistry(bus, TTL, () => Date.now(), probe)
    const events: { channel: string; payload: unknown }[] = []
    bus.onPublish((event) => events.push(event))
    const tabEvents = () =>
      events
        .filter((e) => e.channel === "engine-state")
        .map((e) => e.payload as EngineStatePayload & { tabId?: string })
        .filter((p) => p.tabId)
        .map((p) => ({ tabId: p.tabId, state: p.state }))

    registry.report("t", "turn-start", undefined, "tab-1")
    await vi.advanceTimersByTimeAsync(TTL)

    expect(tabEvents()).toEqual([
      { tabId: "tab-1", state: "running" },
      { tabId: "tab-1", state: "idle" },
    ])
    expect(registry.replaySnapshot().filter((p) => "tabId" in p && p.tabId)).toEqual([])
  })

  it("keeps a turn running while its transcript holds an open tool call, however long it stays silent", async () => {
    registry = new DaemonActivityRegistry(
      bus,
      TTL,
      () => Date.now(),
      async () => ({ mtimeMs: 0, toolOpen: true }),
    )
    registry.report("t", "turn-start")
    await vi.advanceTimersByTimeAsync(TTL * 10)
    expect(states.t).toEqual(["running"])
  })

  it("stops re-arming once the transcript has been unreadable for MAX_UNKNOWN_REARMS probes", async () => {
    registry = new DaemonActivityRegistry(
      bus,
      TTL,
      () => Date.now(),
      async () => ({ unknown: true }),
    )
    registry.report("t", "turn-start")

    await vi.advanceTimersByTimeAsync(TTL * MAX_UNKNOWN_REARMS)
    expect(states.t).toEqual(["running"])

    await vi.advanceTimersByTimeAsync(TTL)
    expect(states.t).toEqual(["running", "idle"])
  })

  it("a readable probe resets the unknown streak, so a long healthy turn never lapses", async () => {
    let readable = false
    registry = new DaemonActivityRegistry(
      bus,
      TTL,
      () => Date.now(),
      async () => (readable ? { mtimeMs: Date.now() } : { unknown: true }),
    )
    registry.report("t", "turn-start")
    await vi.advanceTimersByTimeAsync(TTL * MAX_UNKNOWN_REARMS)
    readable = true
    await vi.advanceTimersByTimeAsync(TTL)
    readable = false
    await vi.advanceTimersByTimeAsync(TTL * MAX_UNKNOWN_REARMS)
    readable = true
    await vi.advanceTimersByTimeAsync(TTL)
    expect(states.t).toEqual(["running"])
  })

  it("does not let an old probe clear a replacement session with the same timestamp", async () => {
    const finish: Array<(value: { completedAt: number }) => void> = []
    registry = new DaemonActivityRegistry(
      bus,
      TTL,
      () => 0,
      () =>
        new Promise((resolve) => {
          finish.push(resolve)
        }),
    )
    registry.report("t", "turn-start", undefined, "tab-1", { id: "old", transcriptPath: "/old" })
    await vi.advanceTimersByTimeAsync(TTL)
    registry.report("t", "turn-start", undefined, "tab-1", { id: "new", transcriptPath: "/new" })
    for (const resolve of finish) resolve({ completedAt: 1 })
    await vi.advanceTimersByTimeAsync(0)
    expect(registry.replaySnapshot()).toEqual(
      expect.arrayContaining([expect.objectContaining({ state: "running", sessionId: "new", transcriptPath: "/new" })]),
    )
    expect(registry.replaySnapshot().some((entry) => entry.state === "idle")).toBe(false)
  })

  it.each([
    ["death", (r: DaemonActivityRegistry) => r.recordEngineDeath("t", "tab-1", { code: 1 }, Date.now())],
    ["rest", (r: DaemonActivityRegistry) => r.observeTab("t", "tab-1", "rest", { correctHookRunningAfterMs: 0 })],
  ] as const)("settles an unknown session's tab and task rollup after its own %s", async (_evidence, settle) => {
    registry = new DaemonActivityRegistry(
      bus,
      TTL,
      () => Date.now(),
      async () => ({ unknown: true }),
    )
    registry.report("t", "turn-start", undefined, "tab-1", { id: "own", transcriptPath: "/own" })
    await vi.advanceTimersByTimeAsync(TTL)
    settle(registry)
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(TTL * 2)
    expect(registry.replaySnapshot().some((entry) => entry.state === "running")).toBe(false)
  })

  it("never clears a sibling's task rollup when the other tab ends", async () => {
    registry = new DaemonActivityRegistry(
      bus,
      TTL,
      () => Date.now(),
      async () => ({ unknown: true }),
    )
    registry.report("t", "turn-start", undefined, "tab-1", { id: "one", transcriptPath: "/one" })
    registry.report("t", "turn-start", undefined, "tab-2", { id: "two", transcriptPath: "/two" })
    registry.recordEngineDeath("t", "tab-1", { code: 1 }, Date.now())
    await vi.advanceTimersByTimeAsync(TTL)
    expect(registry.replaySnapshot().find((p) => !p.tabId)).toMatchObject({ state: "running", transcriptPath: "/two" })
  })

  it("never idles after the entry was cleared during the probe await", async () => {
    let resolveProbe: ((v: { mtimeMs: number }) => void) | undefined
    const probe: ActivityLivenessProbe = vi.fn(
      () =>
        new Promise<{ mtimeMs: number }>((resolve) => {
          resolveProbe = resolve
        }),
    )
    registry = new DaemonActivityRegistry(bus, TTL, () => Date.now(), probe)

    registry.report("t", "turn-start")
    await vi.advanceTimersByTimeAsync(TTL)
    registry.clearTask("t")
    resolveProbe?.({ mtimeMs: 0 })
    await Promise.resolve()
    await Promise.resolve()

    expect(states.t).toEqual(["running", "idle"])
  })
})

describe("readActivityLiveness session scoping", () => {
  const orch = { getTask: () => ({ worktreePath: "/wt" }) }
  const runtimeWith = (detector?: Record<string, unknown>) =>
    ({
      defaultTaskVendor: "claude",
      latestTranscriptMtime: async () => 0,
      createEngineTurnDetector: () => (detector ? { supportsCompletionMarkers: () => true, ...detector } : undefined),
    }) as unknown as Parameters<typeof readActivityLiveness>[1]

  it("prefers the reporting session's own transcript over the worktree scan", async () => {
    const runtime = runtimeWith({
      latestActivity: async () => ({ marker: { id: "sibling", timestampMs: 999 }, mtimeMs: 999 }),
      latestActivityInFile: async () => ({ marker: { id: "own", timestampMs: 5 }, mtimeMs: 7 }),
    })
    await expect(readActivityLiveness(orch, runtime, "t", "claude", "/tp/s1.jsonl")).resolves.toEqual({
      mtimeMs: 7,
      completedAt: 5,
    })
  })

  it("keeps a failed scoped read unknown instead of borrowing a sibling completion", async () => {
    const wide = vi.fn(async () => ({ marker: { id: "sibling", timestampMs: 999 }, mtimeMs: 1000 }))
    const runtime = runtimeWith({
      latestActivity: wide,
      latestActivityInFile: async () => {
        throw new Error("unreadable")
      },
    })
    expect(await readActivityLiveness(orch, runtime, "t", "claude", "/own")).toEqual({ unknown: true })
    expect(wide).not.toHaveBeenCalled()
  })

  it("keeps missing session identity unknown without scanning the worktree", async () => {
    const latestActivityInFile = vi.fn()
    const runtime = runtimeWith({
      latestActivity: vi.fn(async () => ({ marker: null, mtimeMs: 42 })),
      latestActivityInFile,
    })
    await expect(readActivityLiveness(orch, runtime, "t", "claude")).resolves.toEqual({ unknown: true })
    expect(latestActivityInFile).not.toHaveBeenCalled()
  })

  it.each([true, false])(
    "probes only the identified file when marker support is unavailable (detector %s)",
    async (present) => {
      const home = await mkdtemp(join(tmpdir(), "rove-scoped-mtime-"))
      const own = join(home, "own.jsonl")
      const wide = vi.fn(async () => 999)
      const runtime = {
        ...runtimeWith(present ? { supportsCompletionMarkers: () => false } : undefined),
        latestTranscriptMtime: wide,
      }
      try {
        expect(await readActivityLiveness(orch, runtime, "t", "generic", own)).toEqual({ unknown: true })
        expect(await readActivityLiveness(orch, runtime, "t", "generic", home)).toEqual({ unknown: true })
        await writeFile(own, "")
        expect(await readActivityLiveness(orch, runtime, "t", "generic", own)).toEqual({
          mtimeMs: (await stat(own)).mtimeMs,
        })
        expect(wide).not.toHaveBeenCalled()
      } finally {
        await rm(home, { recursive: true, force: true })
      }
    },
  )
})
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

describe("readActivityLiveness on a real codex rollout", () => {
  const orch = { getTask: () => ({ worktreePath: "/wt" }) }
  const runtime = {
    defaultTaskVendor: "codex",
    createEngineTurnDetector: () => new CodexTurnDetector(),
  } as unknown as Parameters<typeof readActivityLiveness>[1]
  const line = (type: string, payload: Record<string, unknown>) =>
    JSON.stringify({ timestamp: "2026-12-18T08:27:59.000Z", type, payload })
  const started = line("event_msg", { type: "task_started" })
  const call = line("response_item", { type: "custom_tool_call", call_id: "c1", name: "exec" })
  const output = line("response_item", { type: "custom_tool_call_output", call_id: "c1" })
  const done = line("event_msg", { type: "task_complete" })

  it.each([
    ["a call still waiting for its output", [started, call], true],
    ["a call that has its output", [started, call, output], undefined],
    ["a turn that completed", [started, call, output, done], undefined],
  ])("%s", async (_, lines, toolOpen) => {
    const dir = await mkdtemp(join(tmpdir(), "rove-codex-rollout-"))
    const path = join(dir, "rollout.jsonl")
    try {
      await writeFile(path, `${lines.join("\n")}\n`)
      expect((await readActivityLiveness(orch, runtime, "t", "codex", path))?.toolOpen).toBe(toolOpen)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
