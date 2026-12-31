import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { AlertWatch, type TaskAlert } from "@sma1lboy/rove-core/lib/pure/notify-state.ts"
import { DaemonActivityRegistry } from "@sma1lboy/rove-daemon/daemon/activity/activity-registry.ts"
import { programStatusActivity } from "@sma1lboy/rove-daemon/daemon/activity/program-status-activity.ts"
import type { TaskActivityState } from "@sma1lboy/rove-daemon/daemon/contracts/attention-contracts.ts"
import { ENGINE_REPORT_HANDLER } from "@sma1lboy/rove-daemon/daemon/handlers/session/handlers-engine-report.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import type { DaemonHandlerContext } from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
import { AttentionInboxStore } from "@sma1lboy/rove-daemon/daemon/stores/attention-inbox.ts"
import { DeliveriesStore } from "@sma1lboy/rove-daemon/daemon/stores/deliveries-store.ts"
import { PromptQueue } from "@sma1lboy/rove-daemon/daemon/stores/prompt-queue.ts"
import { HOLD_MS, WorkerStops } from "@sma1lboy/rove-daemon/daemon/stores/worker-stops.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { daemonRuntime } from "../../src/core/daemon-runtime.ts"
import { fakeCtx } from "./handler-test-context.ts"

const closers: Array<() => void> = []
beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  for (const close of closers.splice(0)) close()
  vi.useRealTimers()
})

function harness(seatState?: TaskActivityState) {
  const tasks: Record<string, Record<string, unknown>> = {
    w1: {
      id: "w1",
      title: "fix login",
      worktreePath: "/w1",
      vendor: "claude",
      dispatcher: { taskId: "m1", tabId: "tab-2" },
    },
    m1: { id: "m1", worktreePath: "/repo", vendor: "claude" },
    solo: { id: "solo", title: "alone", worktreePath: "/solo", vendor: "claude" },
  }
  const { ctx: base } = fakeCtx({ listTasks: () => Object.values(tasks), getTask: (id: string) => tasks[id] })
  const pasted: string[] = []
  const runtime = Object.assign(Object.create(daemonRuntime), {
    roveApiInvocation: () => "rove api",
    deliverPromptToLiveEngineTabDetailed: async (_to: unknown, text: string) => {
      pasted.push(text)
      return { outcome: "delivered", tabId: "tab-2" }
    },
  })
  const bus = new DaemonEventBus()
  const activity = new DaemonActivityRegistry(bus)
  const promptQueue = new PromptQueue(
    bus,
    (id, tab) => activity.stateOf(id, tab),
    async () => "held",
  )
  let answered: number | undefined
  const answer = () => {
    answered = Date.now()
    bus.publish("row.status", { tasks: {}, rev: 1 })
  }
  const rowStatus = { answeredAt: () => answered, awaitingAnswer: () => false, list: () => ({ tasks: {}, rev: 0 }) }
  const ctx = { ...base, bus, runtime, activity, promptQueue, rowStatus } as unknown as DaemonHandlerContext
  const stops = new WorkerStops(bus, () => ctx)
  closers.push(
    () => stops.close(),
    () => promptQueue.close(),
    () => activity.close(),
  )
  if (seatState === "running") activity.report("m1", "turn-start", undefined, "tab-2")
  const asks = (note: string, id = "w1") => activity.report(id, "awaiting-input", { note }, "tab-1")
  const settle = () => vi.advanceTimersByTimeAsync(HOLD_MS)
  return { activity, promptQueue, pasted, asks, settle, answer, bus, ctx }
}

it("tells the dispatcher once which session waits, for what, and how to see it", async () => {
  const h = harness()
  h.asks("Claude needs your permission to use Bash")
  await h.settle()
  h.asks("Claude needs your permission to use Bash")
  await h.settle()
  expect(h.pasted).toEqual([
    '[ROVE WORKER] "fix login" (task w1) is waiting for an answer in tab-1: Claude needs your permission to use Bash. It takes no messages until the user answers in that terminal. See the question: `rove api read-output --task-id w1 --tab tab-1 --source terminal`. If it is a question card and the user has decided: `rove api question-answer --task-id w1 --tab tab-1`.',
  ])
  h.activity.report("w1", "turn-start", undefined, "tab-1")
  h.asks("Claude needs your permission to use Edit")
  await h.settle()
  expect(h.pasted).toHaveLength(2)
})

it("says nothing about a wait that ends at once, or one with no dispatcher", async () => {
  const h = harness()
  h.asks("quick")
  h.activity.report("w1", "turn-start", undefined, "tab-1")
  h.asks("nobody dispatched this", "solo")
  await h.settle()
  expect(h.pasted).toEqual([])
})

it("takes back a notice the busy dispatcher has not read once the wait is over", async () => {
  const h = harness("running")
  h.asks("Bash?")
  await h.settle()
  expect(h.promptQueue.list("m1")).toHaveLength(1)
  h.activity.report("w1", "turn-start", undefined, "tab-1")
  expect(h.promptQueue.list("m1")).toEqual([])
  expect(h.pasted).toEqual([])
})

it("tells a second prompt of the same turn, but none that was answered in the web or the TUI", async () => {
  const h = harness()
  h.asks("Bash?")
  await vi.advanceTimersByTimeAsync(1000)
  h.answer()
  await h.settle()
  expect(h.pasted).toEqual([])
  h.asks("Bash?")
  await h.settle()
  expect(h.pasted).toHaveLength(1)

  const busy = harness("running")
  busy.asks("Bash?")
  await busy.settle()
  busy.answer()
  expect(busy.promptQueue.list("m1")).toEqual([])
})

it("counts a prompt that never left the screen as one wait when another subagent reports work", async () => {
  const h = harness()
  const shownAt = Date.now()
  h.activity.reportScreen("w1", "tab-1", true, undefined, shownAt)
  await h.settle()
  h.activity.report("w1", "turn-start", undefined, "tab-1")
  await vi.advanceTimersByTimeAsync(10)
  h.activity.reportScreen("w1", "tab-1", true, undefined, shownAt)
  await h.settle()
  expect(h.pasted).toHaveLength(1)
  h.activity.report("w1", "turn-start", undefined, "tab-1")
  await vi.advanceTimersByTimeAsync(10)
  h.activity.reportScreen("w1", "tab-1", true, undefined, Date.now())
  await h.settle()
  expect(h.pasted).toHaveLength(2)
})

it("names the sign-in command when the engine is signed out", async () => {
  const h = harness()
  h.activity.report("w1", "turn-failed", { failure: "other", note: "Please run /login · API Error: 401" }, "tab-1")
  await h.settle()
  expect(h.pasted).toHaveLength(1)
  expect(h.pasted[0]).toContain("is signed out in tab-1")
  expect(h.pasted[0]).toContain("claude auth login")
})

it("calls the user once and the dispatcher once when a subagent finishes while another one waits", async () => {
  const h = harness()
  const dir = await mkdtemp(join(tmpdir(), "rove-one-call-"))
  const inbox = new AttentionInboxStore(join(dir, "inbox.json"), h.bus)
  await inbox.init()
  const deliveries = new DeliveriesStore(join(dir, "deliveries.json"))
  await deliveries.init()
  const ctx = Object.assign(h.ctx, { inbox, deliveries })
  const calls: TaskAlert[] = []
  const watch = new AlertWatch(0)
  const look = () => {
    const state = h.activity.stateOf("w1", null) ?? "idle"
    const at = h.activity.entryOf("w1", null)?.at
    watch.next(
      new Map([["w1", state]]),
      inbox.snapshot(),
      (alert) => calls.push(alert),
      undefined,
      () => at,
    )
  }
  look()
  closers.push(
    () => watch.close(),
    h.bus.onPublish(({ channel }) => {
      if (channel === "engine-state" || channel === "attention.inbox") look()
    }),
  )
  const hook = (kind: string) => ENGINE_REPORT_HANDLER.handle({ taskId: "w1", tabId: "tab-1", kind }, ctx)
  await hook("turn-start")
  const status = programStatusActivity(h.activity, () => true, inbox)
  const at = Date.now()
  await status({
    key: "w1::tab-1",
    generation: "one",
    revision: 1,
    at,
    status: { id: "", state: "blocked", kind: "permission", msg: "Bash?", at },
  })
  const filed = inbox.snapshot()
  await hook("turn-complete")
  await hook("turn-start")
  await hook("awaiting-input")
  await hook("turn-complete")
  await h.settle()

  expect(h.activity.stateOf("w1", "tab-1")).toBe("permission_needed")
  expect(calls.map((call) => call.kind)).toEqual(["needs_input"])
  expect(filed.map((item) => item.state)).toEqual(["permission_needed"])
  expect(inbox.snapshot()).toEqual(filed)
  expect(h.pasted).toHaveLength(1)
})
