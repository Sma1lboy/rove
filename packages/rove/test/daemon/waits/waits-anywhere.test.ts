import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { engineSpec } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { classifyScreen } from "@sma1lboy/rove-core/engine/screen/screen-state.ts"
import { DaemonActivityRegistry } from "@sma1lboy/rove-daemon/daemon/activity/activity-registry.ts"
import { dropGonePaneAsks } from "@sma1lboy/rove-daemon/daemon/activity/asks/gone-panes.ts"
import { HeldReports, LOOK_AGAIN_MS } from "@sma1lboy/rove-daemon/daemon/activity/asks/held-reports.ts"
import { programStatusActivity } from "@sma1lboy/rove-daemon/daemon/activity/program-status-activity.ts"
import { ENGINE_REPORT_HANDLER } from "@sma1lboy/rove-daemon/daemon/handlers/session/handlers-engine-report.ts"
import { heldBack } from "@sma1lboy/rove-daemon/daemon/handlers/session/handlers-queue.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import type { DaemonHandlerContext } from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
import { AttentionInboxStore } from "@sma1lboy/rove-daemon/daemon/stores/attention-inbox.ts"
import { DeliveriesStore } from "@sma1lboy/rove-daemon/daemon/stores/deliveries-store.ts"
import { PromptQueue } from "@sma1lboy/rove-daemon/daemon/stores/prompt-queue.ts"
import { RowStatusStore } from "@sma1lboy/rove-daemon/daemon/stores/row-status-store.ts"
import { HOLD_MS, WorkerStops } from "@sma1lboy/rove-daemon/daemon/stores/worker-stops.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { daemonRuntime } from "../../../src/core/daemon-runtime.ts"
import { fakeCtx } from "../handler-test-context.ts"

const closers: Array<() => void> = []
beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  for (const close of closers.splice(0)) close()
  vi.useRealTimers()
})

async function daemon() {
  const worker = {
    id: "w1",
    title: "fix login",
    worktreePath: "/w1",
    vendor: "claude",
    dispatcher: { taskId: "m1", tabId: "tab-1" },
  }
  const tasks = [worker, { id: "m1", worktreePath: "/repo", vendor: "claude" }]
  const { ctx: base } = fakeCtx({ listTasks: () => tasks, getTask: (id: string) => tasks.find((t) => t.id === id) })
  const dir = await mkdtemp(join(tmpdir(), "rove-waits-"))
  const bus = new DaemonEventBus()
  const activity = new DaemonActivityRegistry(bus)
  const inbox = new AttentionInboxStore(join(dir, "inbox.json"), bus)
  await inbox.init()
  const deliveries = new DeliveriesStore(join(dir, "deliveries.json"))
  await deliveries.init()
  const screen: { asks: boolean | null; reads: number } = { asks: null, reads: 0 }
  const told: string[] = []
  const runtime = Object.assign(Object.create(daemonRuntime), {
    roveApiInvocation: () => "rove api",
    screenAsks: async () => {
      screen.reads++
      return screen.asks
    },
    deliverPromptToLiveEngineTabDetailed: async (_to: unknown, text: string) => {
      told.push(text)
      return { outcome: "delivered", tabId: "tab-1" }
    },
  })
  const rowStatus = new RowStatusStore({
    bus,
    listSessions: async () => null,
    readEpisode: async (taskId, tabId, at) => inbox.markRead(taskId, tabId, at),
    anyGui: () => true,
  })
  const promptQueue = new PromptQueue(
    bus,
    (id, tab) => activity.stateOf(id, tab),
    async () => "held",
    Date.now,
    undefined,
    (id, tab) => rowStatus.answeredAt(id, tab),
  )
  const heldReports = new HeldReports()
  const ctx = {
    ...base,
    bus,
    runtime,
    activity,
    inbox,
    deliveries,
    rowStatus,
    promptQueue,
    heldReports,
  } as unknown as DaemonHandlerContext
  const stops = new WorkerStops(bus, () => ctx)
  closers.push(
    () => stops.close(),
    () => promptQueue.close(),
    () => rowStatus.close(),
    () => heldReports.close(),
    () => activity.close(),
  )
  bus.publish("task.snapshot", { tasks } as never)
  const hook = (kind: string) =>
    ENGINE_REPORT_HANDLER.handle({ taskId: "w1", tabId: "tab-1", kind, engine: "claude" }, ctx)
  const status = programStatusActivity(activity, () => true, inbox)
  let revision = 0
  const pane = (state: "blocked" | "working", leaf = "leaf-2") => {
    const at = Date.now()
    const body = { id: "", state, ...(state === "blocked" ? { kind: "permission" as const, msg: "Bash?" } : {}), at }
    return status({ key: `w1::tab-1::${leaf}`, generation: "one", revision: ++revision, at, status: body })
  }
  const row = async () => {
    await vi.advanceTimersByTimeAsync(100)
    return rowStatus.list().tasks.w1
  }
  const look = () => vi.advanceTimersByTimeAsync(LOOK_AGAIN_MS)
  const waits = () => inbox.snapshot().filter((item) => item.state === "permission_needed")
  return { activity, inbox, ctx, screen, told, hook, pane, row, look, waits, rowStatus }
}

describe("a prompt an engine announced by hook", () => {
  it("stays until the screen drops it, whatever another subagent reports meanwhile", async () => {
    const d = await daemon()
    await d.hook("turn-start")
    d.screen.asks = true
    await d.hook("awaiting-input")
    await d.hook("turn-complete")
    await vi.advanceTimersByTimeAsync(HOLD_MS)
    expect((await d.row())?.tabs["tab-1"]?.kind).toBe("needs-input")
    expect(d.waits()).toHaveLength(1)
    expect(d.told).toHaveLength(1)

    await d.hook("turn-start")
    await d.hook("turn-complete")
    d.screen.asks = false
    await d.look()
    await vi.waitFor(() => expect(d.inbox.snapshot().map((item) => item.state)).toEqual(["turn_complete"]))
    expect(d.activity.stateOf("w1", "tab-1")).toBe("turn_complete")
    expect(heldBack(d.ctx, { taskId: "w1", tabId: "tab-1" })).toBeNull()
    expect(d.told).toHaveLength(1)
  })

  it("goes away when the screen shows it was answered, before any hook says so", async () => {
    const d = await daemon()
    await d.hook("turn-start")
    d.screen.asks = true
    await d.hook("awaiting-input")
    await d.look()
    await ENGINE_REPORT_HANDLER.handle({ source: "screen", taskId: "w1", tabId: "tab-1", blocked: false }, d.ctx)
    expect((await d.row())?.tabs["tab-1"]?.kind).toBe("running")
    expect(d.waits()).toEqual([])
  })

  it("answered just before the turn ends leaves the session open to messages", async () => {
    const d = await daemon()
    d.screen.asks = true
    await d.hook("awaiting-input")
    await d.look()
    d.screen.asks = false
    await d.hook("turn-complete")
    await d.row()
    expect(d.activity.stateOf("w1", "tab-1")).toBe("turn_complete")
    expect(heldBack(d.ctx, { taskId: "w1", tabId: "tab-1" })).toBeNull()
  })

  it("no longer holds messages once its tab is closed", async () => {
    const d = await daemon()
    await d.hook("awaiting-input")
    d.ctx.bus.publish("tabs.changed", { taskId: "w1", state: { tabs: [] } } as never)
    d.activity.clearTab("w1", "tab-1")
    await d.row()
    expect(heldBack(d.ctx, { taskId: "w1", tabId: "tab-1" })).toBeNull()
  })

  it("is not taken away by a screen that never showed it, and hooks end it as before", async () => {
    const d = await daemon()
    d.screen.asks = false
    await d.hook("awaiting-input")
    await d.look()
    await ENGINE_REPORT_HANDLER.handle({ source: "screen", taskId: "w1", tabId: "tab-1", blocked: false }, d.ctx)
    expect(d.activity.stateOf("w1", "tab-1")).toBe("permission_needed")
    await d.hook("turn-complete")
    expect(d.activity.stateOf("w1", "tab-1")).toBe("turn_complete")
  })

  it("does not come back when the engine died with a report still held", async () => {
    const d = await daemon()
    d.screen.asks = true
    await d.hook("awaiting-input")
    await d.hook("turn-complete")
    d.activity.recordEngineDeath("w1", "tab-1", { code: 1 }, Date.now())
    d.screen.asks = false
    await d.look()
    expect(d.activity.stateOf("w1", "tab-1")).toBe("dead")
  })

  it("never reads the screen of a session that announced nothing", async () => {
    const d = await daemon()
    d.screen.asks = true
    await d.hook("turn-start")
    await d.look()
    await d.hook("turn-complete")
    expect(d.screen.reads).toBe(0)
    expect(d.waits()).toEqual([])
  })
})

describe("a prompt in a split pane", () => {
  it("marks the tab, the Inbox and the dispatcher, and leaves the tab's own engine open to messages", async () => {
    const d = await daemon()
    await d.hook("turn-start")
    await d.hook("turn-complete")
    await d.pane("blocked")
    await vi.advanceTimersByTimeAsync(HOLD_MS)
    const shown = await d.row()
    expect(shown?.task.kind).toBe("needs-input")
    expect(shown?.tabs["tab-1"]).toMatchObject({ kind: "needs-input", pane: "leaf-2" })
    expect(d.inbox.snapshot()).toMatchObject([
      { tabId: "tab-1", state: "turn_complete" },
      { tabId: "tab-1", state: "permission_needed", detail: { pane: "leaf-2", note: "Bash?" } },
    ])
    expect(d.told).toHaveLength(1)
    expect(d.told[0]).toContain("is waiting for an answer in a split pane of tab-1: Bash?")
    expect(heldBack(d.ctx, { taskId: "w1", tabId: "tab-1" })).toBeNull()

    d.rowStatus.setAnswered("w1", "tab-1")
    expect((await d.row())?.tabs["tab-1"]?.pane).toBe("leaf-2")
    await d.pane("working")
    expect((await d.row())?.tabs["tab-1"]?.kind).not.toBe("needs-input")
    expect(d.waits()).toEqual([])
    expect(d.ctx.promptQueue?.tabsOf("w1")).toEqual(["tab-1"])
  })

  it("goes away with its pane, and a pane that is still open keeps it", async () => {
    const d = await daemon()
    await d.pane("blocked", "leaf-2")
    await d.pane("blocked", "leaf-3")
    await vi.advanceTimersByTimeAsync(10)
    const deps = { activity: d.activity, inbox: d.inbox, ownerOf: (id: string) => id }
    await dropGonePaneAsks([{ key: "w1::tab-1::leaf-3", alive: true }], Date.now(), deps)
    expect(d.waits().map((item) => item.detail?.pane)).toEqual(["leaf-3"])
    expect((await d.row())?.tabs["tab-1"]?.pane).toBe("leaf-3")
  })
})

describe("the Claude prompt screen", () => {
  const manifest = engineSpec("claude").promptScreen
  const read = (text: string) => (manifest ? classifyScreen(manifest, text) : null)
  it.each([
    " Do you want to proceed?\n ❯ 1. Yes\n   2. No\n\n Esc to cancel · Tab to amend",
    " Which one?\n ❯ 1. A\n   2. B\n\n Enter to select · ↑/↓ to navigate · Esc to cancel",
    " ❯ 1. Yes\n   2. No\n\n tab to amend · ctrl+x ctrl+k twice to stop background agents · esc to cancel",
  ])("is recognised (%#)", (text) => expect(read(text)).toBe("blocked"))

  it("is not a working session that quotes a prompt", () => {
    const quoted = "⏺ It says: Do you want to proceed? Esc to cancel\n\n✻ Working… (12s)\n"
    expect(read(`${quoted}────\n❯ \n────\n  ? for shortcuts · esc to interrupt`)).toBeNull()
  })
})
