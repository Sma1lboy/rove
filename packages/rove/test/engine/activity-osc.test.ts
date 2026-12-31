import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { programStatusTurnOver } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { DaemonActivityRegistry } from "@sma1lboy/rove-daemon/daemon/activity/activity-registry.ts"
import { programStatusActivity } from "@sma1lboy/rove-daemon/daemon/activity/program-status-activity.ts"
import type { ProgramStatusEvent } from "@sma1lboy/rove-daemon/daemon/activity/program-status-event.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { AttentionInboxStore } from "@sma1lboy/rove-daemon/daemon/stores/attention-inbox.ts"
import { expect, it, vi } from "vitest"

it("retains same-millisecond transitions, deduplicates recovery, and protects newer hooks on clear", async () => {
  const bus = new DaemonEventBus()
  let now = 1000
  const activity = new DaemonActivityRegistry(bus, 60_000, () => now)
  const inbox = new AttentionInboxStore(
    join(await mkdtemp(join(tmpdir(), "rove-status-")), "inbox.json"),
    bus,
    () => now,
  )
  await inbox.init()
  const accept = programStatusActivity(activity, (id) => id === "task", inbox)
  const event = (revision: number, state: "working" | "blocked" | "done" | null): ProgramStatusEvent => ({
    key: "task::tab-1",
    generation: "one",
    revision,
    at: now,
    status: state === null ? null : { id: "", state, at: now, kind: "permission" },
  })
  const state = () => activity.replaySnapshot().find((s) => s.tabId === "tab-1")?.state
  try {
    await accept(event(1, "working"))
    await accept(event(2, "blocked"))
    expect(state()).toBe("permission_needed")
    expect(inbox.snapshot()[0]?.state).toBe("permission_needed")
    await accept(event(3, "working"))
    expect(inbox.snapshot()).toEqual([])
    await accept(event(4, "done"))
    expect(state()).toBe("turn_complete")
    await accept(event(2, "blocked"))
    expect(state()).toBe("turn_complete")
    await accept(event(5, null))
    expect(state()).toBeUndefined()
    expect(inbox.snapshot()).toEqual([])
    await accept(event(6, "blocked"))
    activity.report("task", "session-start", undefined, "tab-1")
    activity.report("task", "turn-start", undefined, "tab-1")
    await accept(event(7, null))
    expect(state()).toBe("running")
    now++
    await accept(event(8, "done"))
    expect(state()).toBe("turn_complete")
    const restarted = programStatusActivity(activity, () => true, inbox)
    await restarted({ ...event(9, "working"), at: now - 100 })
    expect(state()).toBe("turn_complete")
  } finally {
    activity.close()
  }
})

it("reads Claude's own words for a usage limit as a limit when its terminal status comes after its hook", async () => {
  const activity = new DaemonActivityRegistry(new DaemonEventBus())
  const note = "You've hit your 5-hour limit · resets 1:54am (America/Los_Angeles)"
  try {
    activity.report("task", "turn-failed", { failure: "rate_limit", note }, "tab-1", undefined, undefined, undefined, 1)
    await programStatusActivity(
      activity,
      () => true,
    )({
      key: "task::tab-1",
      generation: "one",
      revision: 1,
      at: 2,
      status: { id: "", state: "error", at: 2, msg: note },
    })
    expect(activity.stateOf("task", "tab-1")).toBe("rate_limited")
  } finally {
    activity.close()
  }
})

it("keeps a subagent's approval while another subagent's hooks report, until the terminal says it is over", async () => {
  let now = 1000
  const bus = new DaemonEventBus()
  const activity = new DaemonActivityRegistry(bus, 60_000, () => now)
  const closed: number[] = []
  const accept = programStatusActivity(activity, () => true, undefined, undefined, undefined, {
    now: () => now,
    promptClosed: (_task, _tab, at) => closed.push(at),
  })
  const event = (revision: number, state: "working" | "blocked"): ProgramStatusEvent => ({
    key: "task::tab-1",
    generation: "one",
    revision,
    at: now,
    status: { id: "", state, at: now, kind: "permission" },
  })
  try {
    await accept(event(1, "blocked"))
    now += 1000
    for (const kind of ["turn-start", "turn-complete"] as const) {
      activity.report("task", kind, undefined, "tab-1")
      expect(activity.stateOf("task", "tab-1")).toBe("permission_needed")
    }
    const afterRestart = new DaemonActivityRegistry(bus, 60_000, () => now)
    afterRestart.report("task", "turn-complete", undefined, "tab-1")
    await programStatusActivity(afterRestart, () => true)({ ...event(1, "blocked"), at: 1000 })
    expect(afterRestart.stateOf("task", "tab-1")).toBe("permission_needed")
    const signedOut = new DaemonActivityRegistry(bus, 60_000, () => now)
    signedOut.report("task", "turn-failed", { note: "Please run /login" }, "tab-1")
    await programStatusActivity(signedOut, () => true, undefined, undefined, undefined, { authGraceMs: 0 })({
      ...event(1, "blocked"),
      at: 1000,
      status: { id: "", state: "blocked", at: 1000, kind: "auth" },
    })
    expect(signedOut.stateOf("task", "tab-1")).toBe("error")
    signedOut.close()
    afterRestart.close()
    now += 1000
    await accept(event(2, "working"))
    expect(activity.stateOf("task", "tab-1")).toBe("running")
    expect(closed).toEqual([now - 1])
    activity.report("task", "turn-complete", undefined, "tab-1")
    expect(activity.stateOf("task", "tab-1")).toBe("turn_complete")
  } finally {
    activity.close()
  }
})

it("recovers done over observed idle, but a real hook's idle remains authoritative", async () => {
  let now = 2000
  const activity = new DaemonActivityRegistry(new DaemonEventBus(), 60_000, () => now)
  const accept = programStatusActivity(activity, () => true)
  const event: ProgramStatusEvent = {
    key: "task::tab-1",
    generation: "one",
    revision: 1,
    at: 1000,
    status: { id: "", state: "done", at: 1000 },
  }
  try {
    activity.observeTab("task", "tab-1", "rest")
    await accept(event)
    expect(activity.replaySnapshot().find((s) => s.tabId)?.state).toBe("turn_complete")
    now++
    activity.report("task", "turn-interrupted", undefined, "tab-1")
    await accept({ ...event, revision: 2 })
    expect(activity.replaySnapshot().find((s) => s.tabId)).toBeUndefined()
    expect(activity.hasHookSince("task", "tab-1", 1000)).toBe(true)
    activity.clearTab("task", "tab-1")
    expect(activity.hasHookSince("task", "tab-1", 1000)).toBe(false)
    now = 3000
    await accept({ ...event, revision: 3, at: now, status: { id: "", state: "idle", at: now } })
    now++
    activity.report("task", "turn-interrupted", undefined, "tab-1")
    await accept({ ...event, revision: 4, at: now - 1 })
    expect(activity.replaySnapshot().find((s) => s.tabId)).toBeUndefined()
  } finally {
    activity.close()
  }
})

it("never revives a dead engine from its older PTY status snapshot", async () => {
  const activity = new DaemonActivityRegistry(new DaemonEventBus(), 60_000, () => 3000)
  const accept = programStatusActivity(activity, () => true)
  const snapshot: ProgramStatusEvent = {
    key: "task::tab-1",
    generation: "one",
    revision: 1,
    at: 1000,
    status: { id: "", state: "working", at: 1000 },
  }
  try {
    activity.recordEngineDeath("task", "tab-1", { code: 1 }, 2000)
    await accept(snapshot)
    expect(activity.replaySnapshot().find((s) => s.tabId)?.state).toBe("dead")
    await accept({ ...snapshot, generation: "two", at: 2500, status: { id: "", state: "working", at: 2500 } })
    expect(activity.replaySnapshot().find((s) => s.tabId)?.state).toBe("running")
  } finally {
    activity.close()
  }
})

it("uses the original signal time when a death record arrives after a replay", async () => {
  const activity = new DaemonActivityRegistry(new DaemonEventBus(), 60_000, () => 3000)
  const accept = programStatusActivity(activity, () => true)
  try {
    await accept({
      key: "task::tab-1",
      generation: "one",
      revision: 1,
      at: 1000,
      status: { id: "", state: "working", at: 1000 },
    })
    activity.recordEngineDeath("task", "tab-1", { code: 1 }, 2000)
    expect(activity.replaySnapshot().find((s) => s.tabId)?.state).toBe("dead")
  } finally {
    activity.close()
  }
})

it("a restarted daemon files only the statuses the one before it never took", async () => {
  const path = join(await mkdtemp(join(tmpdir(), "rove-status-")), "inbox.json")
  let clock = 5000
  const boot = async () => {
    const bus = new DaemonEventBus()
    const activity = new DaemonActivityRegistry(bus)
    const inbox = new AttentionInboxStore(path, bus, () => clock++)
    await inbox.init()
    return { activity, inbox, accept: programStatusActivity(activity, () => true, inbox) }
  }
  const done = (tab: string, at: number): ProgramStatusEvent => ({
    key: `task::${tab}`,
    generation: "one",
    revision: 1,
    at,
    status: { id: "", state: "done", at },
  })
  const before = await boot()
  await before.accept(done("tab-1", 1000))
  await before.accept(done("tab-2", 1100))
  await before.inbox.deleteEpisode("task", "tab-1")
  const kept = before.inbox.snapshot()
  before.activity.close()
  const after = await boot()
  try {
    await after.accept(done("tab-1", 1000))
    await after.accept(done("tab-2", 1100))
    await after.accept(done("tab-4", 1300))
    await after.accept(done("tab-3", 1200))
    expect(after.inbox.snapshot().slice(0, 1)).toEqual(kept)
    expect(after.inbox.snapshot().map((item) => item.tabId)).toEqual(["tab-2", "tab-3", "tab-4"])
  } finally {
    after.activity.close()
  }
})

it("holds transient auth-blocked statuses during startup grace and surfaces them once they stick", async () => {
  vi.useFakeTimers()
  const bus = new DaemonEventBus()
  let now = 10_000
  const activity = new DaemonActivityRegistry(bus, 60_000, () => now)
  const inbox = new AttentionInboxStore(
    join(await mkdtemp(join(tmpdir(), "rove-status-")), "inbox.json"),
    bus,
    () => now,
  )
  await inbox.init()
  const accept = programStatusActivity(activity, () => true, inbox, undefined, undefined, {
    authGraceMs: 3_000,
    now: () => now,
  })
  const state = (tab: string) => activity.replaySnapshot().find((s) => s.tabId === tab)?.state
  const auth = (tab: string, revision: number, at: number): ProgramStatusEvent => ({
    key: `task::${tab}`,
    generation: "one",
    revision,
    at,
    status: { id: "", state: "blocked", kind: "auth", msg: "Sign in required", at },
  })
  try {
    await accept(auth("tab-1", 1, now))
    expect(state("tab-1")).toBeUndefined()
    expect(inbox.snapshot()).toEqual([])

    now += 1_200
    await vi.advanceTimersByTimeAsync(1_200)
    await accept({
      key: "task::tab-1",
      generation: "one",
      revision: 2,
      at: now,
      status: { id: "", state: "idle", at: now },
    })
    now += 3_000
    await vi.advanceTimersByTimeAsync(3_000)
    expect(state("tab-1")).toBeUndefined()
    expect(inbox.snapshot()).toEqual([])

    await accept(auth("tab-2", 1, now))
    now += 2_000
    await vi.advanceTimersByTimeAsync(2_000)
    await accept(auth("tab-2", 2, now))
    expect(state("tab-2")).toBeUndefined()
    const recorded = new Promise<void>((resolve) => {
      bus.onPublish((e) => {
        e.channel === "attention.inbox" && resolve()
      })
    })
    now += 1_000
    await vi.advanceTimersByTimeAsync(1_000)
    await recorded
    expect(state("tab-2")).toBe("permission_needed")
    expect(inbox.snapshot().map((row) => row.tabId)).toEqual(["tab-2"])

    await accept(auth("tab-3", 1, now - 5_000))
    expect(state("tab-3")).toBe("permission_needed")
  } finally {
    activity.close()
    vi.useRealTimers()
  }
})

it("a Claude turn that ends with a background shell still running reads as done, not working", async () => {
  let now = 1000
  const activity = new DaemonActivityRegistry(new DaemonEventBus(), 60_000, () => now)
  const accept = programStatusActivity(activity, () => true, undefined, undefined, undefined, {
    turnOver: programStatusTurnOver,
  })
  const working = (revision: number, msg?: string): ProgramStatusEvent => ({
    key: "task::tab-1",
    generation: "one",
    revision,
    at: now,
    status: { id: "", state: "working", at: now, app: "claude-code", ...(msg ? { msg } : {}) },
  })
  const state = () => activity.replaySnapshot().find((s) => s.tabId === "tab-1")
  try {
    activity.report("task", "turn-start", undefined, "tab-1")
    activity.report("task", "turn-complete", undefined, "tab-1")
    now++
    await accept(working(1, "2 shells still running"))
    expect(state()?.state).toBe("turn_complete")
    now++
    await accept(working(2, "Sleeping 40 seconds"))
    expect(state()?.state).toBe("running")
    await accept({
      ...working(3, "1 shell still running"),
      status: { id: "", state: "working", at: now, msg: "1 shell still running" },
    })
    expect(state()?.state).toBe("running")
  } finally {
    activity.close()
  }
})

it("takes a new PTY host's statuses however it numbers them, and nothing twice", async () => {
  let now = 1000
  const activity = new DaemonActivityRegistry(new DaemonEventBus(), 60_000, () => now)
  const accept = programStatusActivity(activity, () => true)
  const event = (host: number, revision: number, state: "working" | "blocked" | "done"): ProgramStatusEvent => ({
    key: "task::tab-1",
    generation: "one",
    revision,
    at: now,
    host,
    status: { id: "", state, at: now, kind: "permission" },
  })
  const state = () => activity.stateOf("task", "tab-1")
  try {
    await accept(event(1, 8, "working"))
    const late = event(1, 9, "working")
    now++
    await accept(event(2, 1, "blocked"))
    expect(state()).toBe("permission_needed")
    await accept(late)
    expect(state()).toBe("permission_needed")
    now++
    await accept(event(2, 2, "working"))
    await accept(event(2, 1, "blocked"))
    expect(state()).toBe("running")
    now++
    await accept(event(3, 1, "done"))
    expect(state()).toBe("turn_complete")
  } finally {
    activity.close()
  }
})

it("a status a new host only guessed never replaces what the daemon knows, and alone counts only as a prompt", async () => {
  const guess = (generation: string, state: "working" | "blocked" | "done"): ProgramStatusEvent => ({
    key: "task::tab-1",
    generation,
    revision: 1,
    at: 5000,
    host: 2,
    guessed: true,
    status: { id: "", state, at: 5000, kind: "permission" },
  })
  const activity = new DaemonActivityRegistry(new DaemonEventBus())
  const state = () => activity.stateOf("task", "tab-1")
  try {
    const knows = programStatusActivity(activity, () => true)
    await knows({ key: "task::tab-1", generation: "one", revision: 7, at: 1000, host: 1, status: null })
    for (const old of ["working", "blocked"] as const) await knows(guess("one", old))
    expect(state()).toBeUndefined()

    const restarted = programStatusActivity(activity, () => true)
    for (const old of ["working", "done"] as const) await restarted(guess("one", old))
    expect(state()).toBeUndefined()
    await restarted(guess("one", "blocked"))
    expect(state()).toBe("permission_needed")
    await restarted({
      ...guess("one", "working"),
      revision: 6000,
      at: 6000,
      guessed: undefined,
    })
    expect(state()).toBe("running")
  } finally {
    activity.close()
  }
})
