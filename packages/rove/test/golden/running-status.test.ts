import { handleOrchestratorEvent } from "@sma1lboy/rove-client/client/remote-orchestrator-events.ts"
import type {
  EngineTabStateMap,
  OrchestratorSignals,
  TaskEngineState,
} from "@sma1lboy/rove-client/client/remote-orchestrator-payloads.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import {
  type ActivityLivenessProbe,
  DaemonActivityRegistry,
  type EngineStatePayload,
} from "@sma1lboy/rove-daemon/daemon/activity/activity-registry.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { tabStatus } from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"
import { afterEach, describe, expect, it, vi } from "vitest"
import { buildSidebarRowView } from "../../src/tui/panes/sidebar/row-view"
import { tabRowActivity } from "../../src/tui/panes/sidebar/tree-core"

const TASK_ID = "task-1"

const TASK: Task = {
  id: toTaskId(TASK_ID),
  title: "fix sidebar",
  repo: "/repo/rove",
  branch: "feature/sidebar",
  worktreePath: "/repo/rove/worktrees/sidebar",
  kind: "task",
  status: "backlog",
  pinned: false,
  vendor: "claude",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
} as Task

interface RowOpts {
  readonly active?: boolean
  readonly viewed?: boolean
  readonly autoResumes?: boolean
  readonly transcript?: { readonly mtimeMs: number }
}

function harness(opts: { staleMs?: number; probe?: ActivityLivenessProbe } = {}) {
  const bus = new DaemonEventBus()
  const published: EngineStatePayload[] = []

  const makeClient = () => {
    const engineState = createStateCell<ReadonlyMap<string, TaskEngineState>>(new Map())
    const engineTabState = createStateCell<EngineTabStateMap>(new Map())
    const lifecycle = createStateCell<ReadonlyMap<string, { readonly subagents: number }>>(new Map())
    const signals = {
      engineStateAcc: engineState,
      setEngineStateSig: engineState.set,
      engineTabStateAcc: engineTabState,
      setEngineTabStateSig: engineTabState.set,
      engineLifecycleAcc: lifecycle,
      setEngineLifecycleSig: lifecycle.set,
    } as unknown as OrchestratorSignals
    const row = (tabId: string, o: RowOpts = {}) => {
      const tabs = engineTabState().get(TASK_ID)
      const activity = tabRowActivity({
        tabId,
        tabActivities: tabs,
        ...{ taskActivity: engineState().get(TASK_ID), active: o.active === true },
      })
      const status = tabStatus({
        ...(activity ? { activity: { state: activity.state, at: activity.at } } : {}),
        ...(activity?.state === "turn_complete" ? { pending: { state: "turn_complete", at: activity.at } } : {}),
        ...(o.autoResumes ? { autoResumes: true } : {}),
        viewed: o.viewed === true,
      })
      const view = buildSidebarRowView({
        task: TASK,
        status,
        spinnerFrame: 0,
        subtitleBudget: 60,
        truncateBranch: (b) => b,
        ...{ transcript: o.transcript },
      })
      return { activity, loading: view.loading, glyph: view.stateGlyph, tone: view.tone }
    }
    const receive = (payloads: readonly EngineStatePayload[]) => {
      for (const payload of payloads) handleOrchestratorEvent("engine-state", payload, signals)
    }
    return { signals, row, receive }
  }

  const client = makeClient()
  bus.onPublish((event) => {
    if (event.channel !== "engine-state") return
    published.push(event.payload as EngineStatePayload)
    handleOrchestratorEvent("engine-state", event.payload, client.signals)
  })
  const registry = new DaemonActivityRegistry(bus, opts.staleMs, undefined, opts.probe)
  return { registry, published, row: client.row, makeClient }
}

const registries: DaemonActivityRegistry[] = []
const track = <T extends { registry: DaemonActivityRegistry }>(h: T): T => {
  registries.push(h.registry)
  return h
}
afterEach(() => {
  for (const r of registries.splice(0)) r.close()
  vi.useRealTimers()
})

describe("golden: session events → sidebar running state", () => {
  it("a turn-start spins exactly the reporting tab's row", () => {
    const h = track(harness())
    h.registry.report(TASK_ID, "turn-start", undefined, "tab-1", { id: "s1" }, "claude")
    const row = h.row("tab-1")
    expect(row.loading).toBe(true)
    expect(row.tone).toBe("primary")
    const last = h.published.filter((p) => p.tabId).at(-1)
    expect(last).toMatchObject({ taskId: TASK_ID, tabId: "tab-1", state: "running", sessionId: "s1" })
    expect(h.published.at(-1)).toMatchObject({ taskId: TASK_ID, state: "running", sessionId: "s1" })
  })

  it("a Stop after running lands the unseen ●, which digests once seen", () => {
    const h = track(harness())
    h.registry.report(TASK_ID, "turn-start", undefined, "tab-1")
    h.registry.report(TASK_ID, "turn-complete", undefined, "tab-1")
    const unseen = h.row("tab-1")
    expect(unseen.loading).toBe(false)
    expect(unseen.glyph).toBe("●")
    expect(unseen.tone).toBe("primary")
    const seen = h.row("tab-1", { viewed: true })
    expect(seen.glyph).toBe("○")
    expect(seen.tone).toBe("textMuted")
  })

  it("a Stop on a COLD registry completes the turn (fresh daemon, a4f901d5)", () => {
    const h = track(harness())
    h.registry.report(TASK_ID, "turn-complete", undefined, "tab-1")
    expect(h.row("tab-1").glyph).toBe("●")
  })

  it("a Stop on a KNOWN-idle state stays swallowed (automated wake)", () => {
    const h = track(harness())
    h.registry.report(TASK_ID, "session-start", undefined, "tab-1")
    h.registry.report(TASK_ID, "turn-complete", undefined, "tab-1")
    const row = h.row("tab-1", { active: true })
    expect(row.loading).toBe(false)
    expect(row.glyph).not.toBe("●")
  })

  it("an interrupt drops the spinner without a completion lamp", () => {
    const h = track(harness())
    h.registry.report(TASK_ID, "turn-start", undefined, "tab-1")
    expect(h.row("tab-1").loading).toBe(true)
    h.registry.report(TASK_ID, "turn-interrupted", undefined, "tab-1")
    const row = h.row("tab-1", { active: true })
    expect(row.loading).toBe(false)
    expect(row.glyph).not.toBe("●")
  })

  it("an interrupted tab re-lights on its next turn-start, and that turn completes normally", () => {
    const h = track(harness())
    h.registry.report(TASK_ID, "turn-start", undefined, "tab-1")
    h.registry.report(TASK_ID, "turn-interrupted", undefined, "tab-1")
    h.registry.report(TASK_ID, "turn-start", undefined, "tab-1")
    expect(h.row("tab-1").loading).toBe(true)
    h.registry.report(TASK_ID, "turn-complete", undefined, "tab-1")
    expect(h.row("tab-1").glyph).toBe("●")
  })

  it("attention states are sticky words, not spinners — and never lapse-policed", () => {
    const perm = track(harness())
    perm.registry.report(TASK_ID, "awaiting-input", { waiting: "permission" }, "tab-1")
    const permRow = perm.row("tab-1")
    expect(permRow).toMatchObject({ loading: false, glyph: "?", tone: "warning" })
    expect(perm.registry.debugSnapshot().tasks[TASK_ID]?.lapseArmed).toBe(false)
    expect(perm.registry.debugSnapshot().tabs[TASK_ID]?.["tab-1"]?.lapseArmed).toBe(false)

    const limited = track(harness())
    limited.registry.report(TASK_ID, "turn-failed", { failure: "rate_limit" }, "tab-1")
    expect(limited.row("tab-1")).toMatchObject({
      activity: expect.objectContaining({ state: "rate_limited" }),
      loading: false,
      glyph: "!",
      tone: "error",
    })
    expect(limited.row("tab-1", { autoResumes: true })).toMatchObject({
      loading: false,
      glyph: "◷",
      tone: "textMuted",
    })
    expect(limited.registry.debugSnapshot().tasks[TASK_ID]?.lapseArmed).toBe(false)
    expect(limited.registry.debugSnapshot().tabs[TASK_ID]?.["tab-1"]?.lapseArmed).toBe(false)

    const errored = track(harness())
    errored.registry.report(TASK_ID, "turn-failed", { failure: "other" }, "tab-1")
    expect(errored.row("tab-1")).toMatchObject({ loading: false, glyph: "!", tone: "error" })
  })

  it("a tab row never borrows a sibling's spinner (a85f0919)", () => {
    const h = track(harness())
    h.registry.report(TASK_ID, "turn-start", undefined, "tab-1")
    const other = h.row("tab-2", { active: true })
    expect(other.activity).toBeUndefined()
    expect(other.loading).toBe(false)
    expect(h.row("tab-1", { active: false }).loading).toBe(true)
  })

  it("an untagged session cannot light either tab, even when selection changes", () => {
    const h = track(harness())
    h.registry.report(TASK_ID, "turn-start")
    expect(h.row("tab-1", { active: true }).loading).toBe(false)
    expect(h.row("tab-2", { active: false }).loading).toBe(false)
    expect(h.row("tab-2", { active: true }).loading).toBe(false)
    expect(h.row("tab-1", { active: false }).loading).toBe(false)
  })

  it("the lapse watchdog probes THIS session's transcript, then idles (49dfec84)", async () => {
    const probed: Array<string | undefined> = []
    const probe: ActivityLivenessProbe = (_taskId, _vendor, transcriptPath) => {
      probed.push(transcriptPath)
      return Promise.resolve(undefined)
    }
    vi.useFakeTimers()
    const h = track(harness({ staleMs: 25, probe }))
    h.registry.report(TASK_ID, "turn-start", undefined, "tab-1", { id: "s1", transcriptPath: "/t/s1.jsonl" }, "claude")
    h.registry.report(TASK_ID, "turn-start", undefined, "tab-2", { id: "s2", transcriptPath: "/t/s2.jsonl" }, "claude")
    await vi.advanceTimersByTimeAsync(120)
    expect(probed).toContain("/t/s1.jsonl")
    expect(probed).toContain("/t/s2.jsonl")
    expect(h.published.some((p) => p.tabId === "tab-1" && p.state === "idle")).toBe(true)
    expect(h.published.some((p) => p.tabId === "tab-2" && p.state === "idle")).toBe(true)
    expect(h.row("tab-1").loading).toBe(false)
    expect(h.row("tab-2").loading).toBe(false)
  })

  it("a fresh transcript write re-arms the watchdog instead of idling a long turn", async () => {
    vi.useFakeTimers()
    const h = track(harness({ staleMs: 40, probe: () => Promise.resolve({ mtimeMs: Date.now() }) }))
    h.registry.report(TASK_ID, "turn-start", undefined, "tab-1", { id: "s1" }, "claude")
    await vi.advanceTimersByTimeAsync(120)
    expect(h.row("tab-1").loading).toBe(true)
  })

  it("a completion marker at/after turn start ends the lapse regardless of fresh writes", async () => {
    vi.useFakeTimers()
    const h = track(
      harness({ staleMs: 25, probe: () => Promise.resolve({ mtimeMs: Date.now(), completedAt: Date.now() }) }),
    )
    h.registry.report(TASK_ID, "turn-start", undefined, "tab-1", { id: "s1" }, "claude")
    await vi.advanceTimersByTimeAsync(120)
    expect(h.row("tab-1").loading).toBe(false)
  })

  it("a sibling's transcript and events cannot resurrect a completed tab", () => {
    const h = track(harness())
    h.registry.report(TASK_ID, "turn-start", undefined, "tab-1")
    h.registry.report(TASK_ID, "turn-complete", undefined, "tab-1")
    const at = h.published.at(-1)?.at ?? 0
    h.registry.report(TASK_ID, "turn-start", undefined, "tab-2", { id: "sibling" }, "codex")
    expect(h.row("tab-2").loading).toBe(true)
    const busy = h.row("tab-1", { transcript: { mtimeMs: at + 5000 } })
    expect(busy.loading).toBe(false)
    expect(busy.glyph).toBe("●")
    const done = h.row("tab-1", { transcript: { mtimeMs: at + 500 } })
    expect(done.loading).toBe(false)
    expect(done.glyph).toBe("●")
    h.registry.report(TASK_ID, "turn-complete", undefined, "tab-2", { id: "sibling" }, "codex")
    expect(h.row("tab-1", { transcript: { mtimeMs: at + 60_000 } }).loading).toBe(false)
    expect(h.row("tab-2").loading).toBe(false)
  })

  it("replay lights a late subscriber's rows (reattach without new events)", () => {
    const h = track(harness())
    h.registry.report(TASK_ID, "turn-start", undefined, "tab-1", { id: "s1" }, "claude")
    const late = h.makeClient()
    late.receive(h.registry.replaySnapshot())
    expect(late.row("tab-1").loading).toBe(true)
  })
})
