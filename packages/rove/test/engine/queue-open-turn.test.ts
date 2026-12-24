import { engineTitleTurnHint } from "@sma1lboy/rove-core/engine/core/registry.ts"
import {
  type ObservedPtySession,
  startActivityObserver,
} from "@sma1lboy/rove-daemon/daemon/activity/activity-observer.ts"
import { DaemonActivityRegistry } from "@sma1lboy/rove-daemon/daemon/activity/activity-registry.ts"
import { programStatusActivity } from "@sma1lboy/rove-daemon/daemon/activity/program-status-activity.ts"
import type { ProgramStatusEvent } from "@sma1lboy/rove-daemon/daemon/activity/program-status-event.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { PromptQueue, SETTLE_MS } from "@sma1lboy/rove-daemon/daemon/stores/prompt-queue.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const TAB = { taskId: "T1", tabId: "tab-1" }
const undo: Array<() => unknown> = []

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(async () => {
  for (const step of undo.splice(0).reverse()) await step()
  vi.useRealTimers()
})

function world(opts: { vendor: string; title: string; status?: Partial<ProgramStatusEvent> }) {
  const bus = new DaemonEventBus()
  const activity = new DaemonActivityRegistry(bus)
  const stateOf = () => activity.stateOf(TAB.taskId, TAB.tabId)
  const turn = { open: true }
  const sent: string[] = []
  const landing = { done: Promise.resolve() }
  const queue = new PromptQueue(
    bus,
    stateOf,
    async (item) => {
      sent.push(item.text)
      await landing.done
      return null
    },
    undefined,
    () => new Promise((resolve) => setTimeout(resolve, SETTLE_MS)),
    undefined,
    undefined,
    () => turn.open,
  )
  const session: { -readonly [K in keyof ObservedPtySession]: ObservedPtySession[K] } = {
    key: "T1::tab-1",
    alive: true,
    pid: 42,
    title: opts.title,
    totalBytes: 100,
    generation: "g",
  }
  const host = { sessions: [session] as ObservedPtySession[] | null }
  const receive = programStatusActivity(activity, () => true, undefined, undefined, undefined, {
    turns: {
      report: async (_task, _tab, kind) => {
        if (kind === "turn-start") turn.open = true
        else if (kind !== "awaiting-input") turn.open = false
      },
    },
  })
  undo.push(
    startActivityObserver(
      activity,
      {
        listSessions: async () => host.sessions,
        foregroundEngines: async (pids) => new Map(pids.map((pid) => [pid, { vendor: opts.vendor, pid: process.pid }])),
        titleTurnHint: engineTitleTurnHint,
        onProgramStatusEvent: receive,
        onTurnOver: () => {
          turn.open = false
        },
        onLooked: (tabs) => queue.look(tabs),
      },
      () => true,
      { log: () => {} },
    ),
    () => queue.close(),
    () => activity.close(),
  )
  const waits = () => queue.rows().map((row) => row.waits)
  return { activity, queue, stateOf, turn, sent, session, host, receive, waits, landing }
}

const pass = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000)

describe("a message waiting behind a turn that is on record", () => {
  it("stays while an engine that says nothing about itself is quiet, and goes in when the turn ends", async () => {
    const w = world({ vendor: "kimi", title: "kimi" })
    w.activity.report(TAB.taskId, "turn-start", undefined, TAB.tabId)
    expect(w.queue.add({ ...TAB, text: "next" }).queued).toBe(true)
    await pass(130)
    expect(w.stateOf()).toBe("idle")
    expect(w.sent).toEqual([])
    expect(w.waits()).toEqual(["quiet"])
    w.turn.open = false
    await pass(12)
    expect(w.sent).toEqual(["next"])
  })

  it("goes in when asked for by hand, and only the first in line can be", async () => {
    const w = world({ vendor: "kimi", title: "kimi" })
    w.activity.report(TAB.taskId, "turn-start", undefined, TAB.tabId)
    w.queue.add({ ...TAB, text: "one" })
    w.queue.add({ ...TAB, text: "two" })
    const [one, two] = w.queue.list()
    expect(w.queue.sendNow(one?.id ?? "")).toEqual({ sending: false, reason: "turn" })
    await pass(70)
    expect(w.queue.sendNow(two?.id ?? "")).toEqual({ sending: false, reason: "line" })
    expect(w.queue.sendNow("q-99")).toEqual({ sending: false, reason: "not-found" })
    expect(w.queue.sendNow(one?.id ?? "")).toEqual({ sending: true })
    expect(w.waits()).toEqual(["sending", "line"])
    await pass(2)
    expect(w.sent).toEqual(["one"])
    await pass(30)
    expect(w.sent).toEqual(["one"])
  })

  it("goes in once, however often and from however many places it is sent by hand", async () => {
    const w = world({ vendor: "kimi", title: "kimi" })
    w.activity.report(TAB.taskId, "turn-start", undefined, TAB.tabId)
    w.queue.add({ ...TAB, text: "one" })
    w.queue.add({ ...TAB, text: "two" })
    await pass(70)
    const id = w.queue.list()[0]?.id ?? ""
    let land = () => {}
    w.landing.done = new Promise<void>((resolve) => {
      land = resolve
    })
    expect([w.queue.sendNow(id), w.queue.sendNow(id)]).toEqual([
      { sending: true },
      { sending: false, reason: "sending" },
    ])
    await pass(1)
    expect(w.queue.sendNow(id)).toEqual({ sending: false, reason: "sending" })
    await pass(1)
    expect(w.sent).toEqual(["one"])
    expect(w.queue.sendNow(id)).toEqual({ sending: false, reason: "pasting" })
    land()
    await pass(30)
    expect(w.queue.sendNow(id)).toEqual({ sending: false, reason: "not-found" })
    expect(w.sent).toEqual(["one"])
    expect(w.waits()).toEqual(["quiet"])
  })

  it("is not replaced by the next one when it is taken back right after being sent by hand", async () => {
    const w = world({ vendor: "kimi", title: "kimi" })
    w.activity.report(TAB.taskId, "turn-start", undefined, TAB.tabId)
    w.queue.add({ ...TAB, text: "one" })
    w.queue.add({ ...TAB, text: "two" })
    await pass(70)
    const [one] = w.queue.list()
    expect(w.queue.sendNow(one?.id ?? "")).toEqual({ sending: true })
    expect(w.queue.cancel(one?.id ?? "")).toEqual({ cancelled: true })
    await pass(130)
    expect(w.sent).toEqual([])
    expect(w.waits()).toEqual(["quiet"])
    w.turn.open = false
    await pass(12)
    expect(w.sent).toEqual(["two"])
  })

  it("goes in when the engine clears its status, but not when only the terminal is reset", async () => {
    const w = world({ vendor: "kimi", title: "kimi" })
    const tell = (revision: number, state: "working" | null, reset?: true) =>
      w.receive({
        key: "T1::tab-1",
        generation: "g",
        revision,
        at: Date.now(),
        status: state && { id: "", state, at: Date.now() },
        ...(reset ? { reset } : {}),
      })
    await tell(1, "working")
    w.queue.add({ ...TAB, text: "next" })
    await pass(5)
    await tell(2, null, true)
    await pass(130)
    expect(w.sent).toEqual([])
    expect(w.waits()).toEqual(["quiet"])
    await tell(3, "working")
    await pass(5)
    await tell(4, null)
    await pass(12)
    expect(w.sent).toEqual(["next"])
  })

  it("goes in soon after the engine's own title says it is at rest", async () => {
    const w = world({ vendor: "codex", title: "⠹ build" })
    w.activity.report(TAB.taskId, "turn-start", undefined, TAB.tabId)
    w.queue.add({ ...TAB, text: "next" })
    await pass(25)
    w.session.title = "build"
    await pass(12)
    expect(w.turn.open).toBe(false)
    expect(w.sent).toEqual(["next"])
  })

  it("is held when it is written before a restarted daemon has seen the session", async () => {
    const w = world({ vendor: "kimi", title: "kimi" })
    expect(w.stateOf()).toBeUndefined()
    expect(w.queue.add({ ...TAB, text: "next" }).queued).toBe(true)
    await pass(15)
    expect(w.sent).toEqual([])
    w.turn.open = false
    await pass(45)
    expect(w.sent).toEqual(["next"])
  })
})

describe("a terminal host that stops answering", () => {
  it("does not end a turn known only from its output until it stays away", async () => {
    const w = world({ vendor: "kimi", title: "kimi" })
    w.turn.open = false
    await pass(5)
    w.session.totalBytes += 50
    await pass(10)
    expect(w.stateOf()).toBe("running")
    w.queue.add({ ...TAB, text: "next" })
    w.host.sessions = null
    await pass(9)
    w.session.totalBytes += 50
    w.host.sessions = [w.session]
    await pass(10)
    expect(w.stateOf()).toBe("running")
    expect(w.sent).toEqual([])
    w.host.sessions = null
    await pass(25)
    expect(w.stateOf()).toBe("idle")
  })
})

describe("a new terminal host that repeats what the old one said", () => {
  const event = (host: number, state: "working" | "blocked", at: number): ProgramStatusEvent => ({
    key: "T1::tab-1",
    generation: "g",
    revision: 5,
    at,
    host,
    status: { id: "", state, at, ...(state === "blocked" ? { kind: "permission" as const } : {}) },
  })

  it("puts a turn back that was taken for finished in between, but not one that did finish", async () => {
    const activity = new DaemonActivityRegistry(new DaemonEventBus())
    undo.push(() => activity.close())
    const receive = programStatusActivity(activity, () => true)
    const at = Date.now()
    await receive(event(1, "working", at))
    activity.observeTab("T1", "tab-1", "rest", { correctHookRunningAfterMs: 0 })
    expect(activity.stateOf("T1", "tab-1")).toBe("idle")
    await receive(event(2, "working", at))
    expect(activity.stateOf("T1", "tab-1")).toBe("running")

    activity.report("T1", "turn-complete", undefined, "tab-1", undefined, undefined, undefined, at + 1)
    await receive(event(3, "working", at))
    expect(activity.stateOf("T1", "tab-1")).toBe("turn_complete")
  })

  it("does not announce a waiting approval again", async () => {
    const activity = new DaemonActivityRegistry(new DaemonEventBus())
    undo.push(() => activity.close())
    const record = vi.fn(async () => {})
    const receive = programStatusActivity(activity, () => true, {
      record,
      deleteEpisode: async () => {},
      claimStatus: async () => {},
      takenBeforeBoot: () => false,
      settledBeforeBoot: () => false,
      held: () => undefined,
    } as unknown as Parameters<typeof programStatusActivity>[2])
    const at = Date.now()
    await receive(event(1, "blocked", at))
    await receive(event(2, "blocked", at))
    expect(activity.stateOf("T1", "tab-1")).toBe("permission_needed")
    expect(record).toHaveBeenCalledTimes(1)
  })
})
