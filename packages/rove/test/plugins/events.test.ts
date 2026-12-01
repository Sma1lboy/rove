import { PluginEventReducer } from "@sma1lboy/rove-daemon/plugins/events"
import { describe, expect, it } from "vitest"

function task(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    title: `t-${id}`,
    repo: "/repo",
    branch: `rove/${id}`,
    worktreePath: `/wt/${id}`,
    kind: "task",
    status: "active",
    pinned: false,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
    ...extra,
  }
}

function snapshot(reducer: PluginEventReducer, ids: string[]) {
  return reducer.reduce({
    channel: "task.snapshot",
    payload: { tasks: ids.map((id) => task(id)) },
  } as never)
}

describe("PluginEventReducer", () => {
  it("treats the first task snapshot as baseline, then diffs", () => {
    const reducer = new PluginEventReducer(() => 42)
    expect(snapshot(reducer, ["a", "b"])).toEqual([])
    const created = snapshot(reducer, ["a", "b", "c"])
    expect(created.map((e) => [e.event, e.taskId])).toEqual([
      ["task.created", "c"],
      ["worktree.created", "c"],
    ])
    const deleted = snapshot(reducer, ["a"])
    expect(deleted.map((e) => [e.event, e.taskId])).toEqual([
      ["task.deleted", "b"],
      ["task.deleted", "c"],
    ])
  })

  it("emits worktree.created when a task's worktree path goes empty → set", () => {
    const reducer = new PluginEventReducer(() => 1)
    const feed = (tasks: Record<string, unknown>[]) =>
      reducer.reduce({ channel: "task.snapshot", payload: { tasks } } as never)
    feed([task("a", { worktreePath: "" })])
    const events = feed([task("a", { worktreePath: "/wt/a" })])
    expect(events.map((e) => e.event)).toEqual(["task.changed", "worktree.created"])
    expect(
      reducer.reduce({
        channel: "task.jobs",
        payload: { taskId: "a", kind: "ensureWorktree", phase: "done" },
      } as never),
    ).toEqual([])
  })

  it("emits task.changed with fields/from/to and task.pr-changed", () => {
    const reducer = new PluginEventReducer(() => 9)
    const feed = (tasks: Record<string, unknown>[]) =>
      reducer.reduce({ channel: "task.snapshot", payload: { tasks } } as never)
    feed([task("a")])
    const changed = feed([task("a", { title: "renamed", pinned: true })])
    expect(changed.map((e) => e.event)).toEqual(["task.changed"])
    expect(changed[0]?.detail).toEqual({
      fields: ["title", "pinned"],
      from: { title: "t-a", pinned: false },
      to: { title: "renamed", pinned: true },
    })
    const pr = feed([task("a", { title: "renamed", pinned: true, prStatus: { state: "open" } })])
    expect(pr.map((e) => e.event)).toEqual(["task.pr-changed"])
    expect(pr[0]?.detail).toEqual({ to: { state: "open" } })
    expect(feed([task("a", { title: "renamed", pinned: true, prStatus: { state: "open" } })])).toEqual([])
  })

  it("emits agent.* only on state transitions, keyed per task+tab", () => {
    const reducer = new PluginEventReducer(() => 7)
    const feed = (taskId: string, state: string, tabId?: string) =>
      reducer.reduce({ channel: "engine-state", payload: { taskId, tabId, state, at: 0 } } as never)

    expect(feed("a", "running")).toEqual([expect.objectContaining({ event: "agent.running", taskId: "a" })])
    expect(feed("a", "running")).toEqual([])
    expect(feed("a", "turn_complete")).toEqual([expect.objectContaining({ event: "agent.turn-complete" })])
    expect(feed("a", "running", "tab2")).toEqual([
      expect.objectContaining({ event: "agent.running", taskId: "a", tabId: "tab2" }),
    ])
    expect(feed("a", "permission_needed", "tab2")).toEqual([
      expect.objectContaining({ event: "agent.permission-needed", taskId: "a", tabId: "tab2" }),
    ])
    expect(feed("b", "rate_limited")).toEqual([expect.objectContaining({ event: "agent.rate-limited", taskId: "b" })])
  })

  it("agent.rate-limit-recovered: once, on the first completed turn after a limit, never from the rollup", () => {
    let now = 1_000
    const reducer = new PluginEventReducer(() => now)
    const feed = (state: string, tabId?: string) =>
      reducer
        .reduce({ channel: "engine-state", payload: { taskId: "a", tabId, state, at: 0 } } as never)
        .filter((e) => e.event === "agent.rate-limit-recovered")

    feed("rate_limited", "tab-1")
    feed("rate_limited")
    now = 61_000
    expect(feed("running", "tab-1")).toEqual([])
    feed("running")
    now = 90_000
    expect(feed("turn_complete", "tab-1")).toEqual([
      expect.objectContaining({
        taskId: "a",
        tabId: "tab-1",
        detail: { limitedAt: new Date(1_000).toISOString(), limitedForMs: 89_000 },
      }),
    ])
    expect(feed("turn_complete")).toEqual([])
    feed("running", "tab-1")
    expect(feed("turn_complete", "tab-1")).toEqual([])
  })
})
