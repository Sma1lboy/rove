import { DaemonActivityRegistry } from "@sma1lboy/rove-daemon/daemon/activity/activity-registry.ts"
import {
  CHECKS_PER_PASS,
  type IdleEvictDeps,
  type LiveEngine,
  RECHECK_MS,
  createIdleEvictor,
} from "@sma1lboy/rove-daemon/daemon/quota/engine-idle-evict.ts"
import { type IdleEvictGuardDeps, idleEvictGuards } from "@sma1lboy/rove-daemon/daemon/quota/idle-evict-guards.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { describe, expect, it } from "vitest"

const MIN = 60_000
const NOW = 1_000 * MIN

const engine = (id: string, quietMin = 300, extra: Partial<LiveEngine> = {}): LiveEngine => ({
  key: `${id}::tab-1`,
  taskId: id,
  tabId: "tab-1",
  vendor: "claude",
  generation: `g-${id}`,
  offset: 10,
  status: "done",
  seenAt: NOW - 300 * MIN,
  lastActiveAt: NOW - quietMin * MIN,
  ...extra,
})

function rig(over: Partial<IdleEvictDeps> = {}) {
  const evicted: string[] = []
  const checked: string[] = []
  const log: string[] = []
  const run = createIdleEvictor({
    config: () => ({ limit: 1, cooldownMs: 30 * MIN }),
    heldBy: () => null,
    busyInside: async ({ taskId }) => {
      checked.push(taskId)
      return null
    },
    evict: async ({ taskId }) => {
      evicted.push(taskId)
      return { evicted: true }
    },
    log: (_event, line) => log.push(line),
    ...over,
  })
  return { run, evicted, checked, log }
}

describe("createIdleEvictor", () => {
  it("puts away only the excess, least recently used first", async () => {
    const { run, evicted } = rig({ config: () => ({ limit: 2, cooldownMs: 30 * MIN }) })
    await run([engine("new", 40), engine("oldest", 300), engine("old", 120), engine("x", 31)], NOW)
    expect(evicted).toEqual(["oldest", "old"])
  })

  it("does nothing at the limit, while the setting is off, or before a session has been quiet or watched for long enough", async () => {
    const atLimit = rig()
    await atLimit.run([engine("a")], NOW)
    const off = rig({ config: () => null })
    await off.run([engine("a"), engine("b")], NOW)
    const fresh = rig()
    await fresh.run([engine("a", 10), engine("b", 300, { seenAt: NOW - 1_000 })], NOW)
    expect([atLimit.evicted, off.evicted, fresh.evicted]).toEqual([[], [], []])
  })

  it("goes on to the next session when one is busy inside, and does not look into that one again for a while", async () => {
    const checked: string[] = []
    const { run, evicted } = rig({
      busyInside: async ({ taskId }) => {
        checked.push(taskId)
        return taskId === "a" ? "running a background command" : null
      },
    })
    await run([engine("a", 300), engine("b", 200)], NOW)
    expect(evicted).toEqual(["b"])
    await run([engine("a", 300), engine("c", 5)], NOW + MIN)
    expect(checked).toEqual(["a", "b"])
    await run([engine("a", 300), engine("c", 5)], NOW + RECHECK_MS)
    expect(checked).toEqual(["a", "b", "a"])
  })

  it("does not stop a session that got work while it was being checked", async () => {
    let busy = false
    const { run, evicted } = rig({
      heldBy: () => (busy ? "working or waiting" : null),
      busyInside: async () => {
        busy = true
        return null
      },
    })
    await run([engine("a"), engine("b")], NOW)
    expect(evicted).toEqual([])
  })

  it("reads a few conversations per pass, and says once why the rest stay", async () => {
    const { run, checked, log } = rig({ evict: async () => ({ evicted: false, reason: "attached" }) })
    const many = Array.from({ length: CHECKS_PER_PASS + 2 }, (_, i) => engine(`t${i}`))
    await run(many, NOW)
    expect(checked).toHaveLength(CHECKS_PER_PASS)
    await run(many, NOW + 1_000)
    expect(log).toEqual([
      `${CHECKS_PER_PASS + 1} over the limit of 1; kept: ${CHECKS_PER_PASS} attached, 2 not checked yet`,
    ])
  })
})

type Over = Partial<Omit<IdleEvictGuardDeps, "runtime" | "activity">> & {
  readonly task?: object
  readonly tab?: object
  readonly others?: readonly object[]
  readonly runtime?: Partial<IdleEvictGuardDeps["runtime"]>
}

function guardsWith(over: Over = {}) {
  const activity = new DaemonActivityRegistry(new DaemonEventBus())
  const { task, tab, others = [], runtime, ...rest } = over
  const row = { id: "a", vendor: "claude", worktreePath: "/w", ...task }
  const guards = idleEvictGuards({
    orch: { getTask: (id: string) => (id === "a" ? row : undefined), listTasks: () => [row, ...others] } as never,
    runtime: {
      defaultTaskVendor: "claude",
      canResumeEngine: () => true,
      commandsRunning: async () => false,
      timersWaiting: async () => false,
      screenAsks: async () => false,
      sessionTranscript: async () => "/saved.jsonl",
      ...runtime,
    },
    activity,
    automations: { list: () => [] },
    deliveries: { awaitingOn: () => [], claims: { isClaimed: () => false } as never },
    tabsOf: () => ({
      tabs: [{ id: "tab-1", ordinal: 1, kind: "engine", spawned: true, sessionId: "s1", ...tab }],
      nextOrdinal: 2,
    }),
    ...rest,
  })
  return { ...guards, activity }
}

describe("idleEvictGuards", () => {
  it("lets go of a session whose finished turn nobody has read yet, and of one at rest", () => {
    const { heldBy, activity } = guardsWith({ inbox: { held: () => ({ state: "turn_complete" }) as never } })
    activity.report("a", "turn-start", undefined, "tab-1")
    activity.report("a", "turn-complete", undefined, "tab-1")
    expect(activity.stateOf("a", "tab-1")).toBe("turn_complete")
    expect(heldBy(engine("a"))).toBeNull()
    activity.clearTab("a", "tab-1")
    activity.observeTab("a", "tab-1", "rest")
    expect(activity.stateOf("a", "tab-1")).toBe("idle")
    expect(heldBy(engine("a"))).toBeNull()
  })

  it.each([
    ["running", "turn-start", undefined],
    ["asking", "awaiting-input", undefined],
    ["out of quota", "turn-failed", { failure: "rate_limit" }],
    ["failed", "turn-failed", { failure: "other" }],
  ] as const)("keeps a session that is %s", (_label, kind, detail) => {
    const { heldBy, activity } = guardsWith()
    activity.report("a", kind, detail, "tab-1")
    expect(heldBy(engine("a"))).toBe("working or waiting")
  })

  const awaiting = { awaitingOn: (id: string) => (id === "w" ? [{}] : []), claims: { isClaimed: () => false } }
  it.each<[string, Over]>([
    ["with an open turn on record", { turns: { isOpen: () => true } }],
    ["with an unanswered question in the Inbox", { inbox: { held: () => ({ state: "permission_needed" }) as never } }],
    ["with a decision waiting", { gates: { list: () => [{}] as never } }],
    ["that owes a report", { deliveries: { ...awaiting, awaitingOn: () => [{}] } as never }],
    ["that is being sent a prompt", { deliveries: { ...awaiting, claims: { isClaimed: () => true } } as never }],
    ["waiting for its quota to reset", { task: { quotaResume: { resumeAt: "2026-01-01" } } }],
    [
      "whose worker is still busy",
      { others: [{ id: "w", dispatcher: { taskId: "a", tabId: "tab-1" } }], deliveries: awaiting as never },
    ],
    ["that is pinned", { task: { pinned: true } }],
    ["of a bot", { task: { connector: "bot" } }],
    ["of a routine", { automations: { list: () => [{ sessionTaskId: "a" }] as never } }],
    ["a routine writes to", { automations: { list: () => [{ target: { taskId: "a", tabId: "tab-1" } }] as never } }],
    ["that fixes its own CI", { task: { autoFixCi: { attempts: 0 } } }],
    ["somebody has open, or with a queued prompt", { inUse: () => true }],
    ["without a conversation to resume", { tab: { sessionId: undefined } }],
    ["whose engine cannot resume", { runtime: { canResumeEngine: () => false } }],
    ["being reopened", { tab: { reopening: Date.now() } }],
  ])("keeps a session %s", (_label, over) => {
    expect(guardsWith().heldBy(engine("a"))).toBeNull()
    expect(guardsWith(over).heldBy(engine("a"))).not.toBeNull()
  })

  it("keeps a session whose engine says it is still working after its turn ended", () => {
    expect(guardsWith().heldBy(engine("a", 300, { status: "working" }))).toBe("working or waiting")
  })

  it.each<[string, Over["runtime"]]>([
    ["runs a background command", { commandsRunning: async () => true }],
    ["cannot say whether a command runs", { commandsRunning: async () => "unknown" }],
    ["waits on a timer", { timersWaiting: async () => true }],
    ["shows a question on its screen", { screenAsks: async () => true }],
    ["has no saved conversation", { sessionTranscript: async () => null }],
  ])("keeps an engine that %s", async (_label, runtime) => {
    expect(await guardsWith().busyInside(engine("a"))).toBeNull()
    expect(await guardsWith({ runtime }).busyInside(engine("a"))).not.toBeNull()
  })
})
