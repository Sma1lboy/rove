import { DaemonActivityRegistry } from "@sma1lboy/rove-daemon/daemon/activity/activity-registry.ts"
import type { TaskActivityState } from "@sma1lboy/rove-daemon/daemon/contracts/attention-contracts.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import type { DaemonHandlerContext } from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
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
  return { activity, promptQueue, pasted, asks, settle, answer }
}

it("tells the dispatcher once which session waits, for what, and how to see it", async () => {
  const h = harness()
  h.asks("Claude needs your permission to use Bash")
  await h.settle()
  h.asks("Claude needs your permission to use Bash")
  await h.settle()
  expect(h.pasted).toEqual([
    '[ROVE WORKER] "fix login" (task w1) is waiting for an answer in tab-1: Claude needs your permission to use Bash. It takes no messages until the user answers in that terminal. See the question: `rove api read-output --task-id w1 --tab tab-1 --source terminal`.',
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
