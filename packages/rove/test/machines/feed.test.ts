import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { MachineFeed } from "@sma1lboy/rove-client/machines/feed.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { describe, expect, it } from "vitest"

const task = (id: string, extra: Partial<Task> = {}) => ({ id, title: id, repo: "/r", ...extra }) as Task

function fakeLocal() {
  const tasks = createStateCell<Task[]>([task("local-1")])
  const machines = createStateCell<unknown>(null)
  const orch = {
    tasksSignal: () => tasks,
    rawChannelSignal: () => machines,
    sendFarTasksWith: () => {},
  } as unknown as RemoteOrchestrator
  return { orch, tasks, machines }
}

const push = (aliases: string[], tasks: Task[]) => ({
  machines: aliases.map((alias) => ({ alias, hostLabel: alias, state: "online" })),
  tasks,
  live: { activity: { "box-1": { state: "working", at: 1 } }, changes: {}, tokens: {} },
})

describe("MachineFeed", () => {
  it("follows machines registered and removed after it started", () => {
    const { orch, tasks, machines } = fakeLocal()
    const feed = new MachineFeed(orch)
    expect(feed.tasksSignal().get()).toBe(tasks.get())

    const remote = task("box-1", { origin: { machineId: "box", hostLabel: "box" } })
    machines.set(push(["box"], [remote]))
    expect(
      feed
        .tasksSignal()
        .get()
        .map((t) => [t.id, t.origin?.machineId]),
    ).toEqual([
      ["local-1", "local"],
      ["box-1", "box"],
    ])
    expect(
      feed
        .machinesSignal()
        .get()
        .map((m) => m.alias),
    ).toEqual(["box"])
    expect(feed.liveSignal().get().activity.get("box-1")?.state).toBe("working")

    machines.set(push([], []))
    expect(feed.tasksSignal().get()).toBe(tasks.get())
    expect(feed.machinesSignal().get()).toEqual([])
  })

  it("shows a session as archived, or restored, while the daemon is still telling its computer", () => {
    const { orch, machines } = fakeLocal()
    const feed = new MachineFeed(orch)
    const origin = { machineId: "box", hostLabel: "box" }
    const plain = push(["box"], [task("box-1", { origin }), task("box-2", { origin, archived: true })])
    const archived = () =>
      feed
        .tasksSignal()
        .get()
        .flatMap((t) => (t.archived ? [t.id] : []))
    const problem = { id: "j", machine: "box", refused: [], failed: [] }
    machines.set({ ...plain, archives: { over: { "box-1": true, "box-2": false }, problems: [problem] } })
    expect(archived()).toEqual(["box-1"])
    expect(feed.archiveProblemsSignal().get()).toEqual([problem])
    machines.set({ ...plain, archives: { over: {}, gone: ["box-1"], problems: [] } })
    expect(
      feed
        .tasksSignal()
        .get()
        .map((t) => t.id),
    ).toEqual(["local-1", "box-2"])
    machines.set(plain)
    expect(archived()).toEqual(["box-2"])
    expect(feed.archiveProblemsSignal().get()).toEqual([])
  })

  it("keeps remote rows but drops stale activity on either side of the hub", () => {
    const { orch, machines } = fakeLocal()
    const feed = new MachineFeed(orch)
    const origin = { machineId: "box", hostLabel: "box" }
    const remote = task("box-1", { origin })
    const online = push(["box"], [remote])
    const activity = () => feed.liveSignal().get().activity.get("box-1")
    machines.set(online)
    expect(activity()).toBeDefined()
    machines.set(push(["box"], [task("box-1", { origin: { ...origin, stale: true } })]))
    expect(activity()).toBeUndefined()
    expect(feed.tasksSignal().get()[1]?.origin?.stale).toBe(true)
    machines.set(online)
    expect(activity()).toBeDefined()
    machines.set({ ...online, live: { ...online.live, asks: { box: { attention: [], gates: [] } } } })
    machines.set(null)
    expect(activity()).toBeUndefined()
    expect(feed.liveSignal().get().asks.has("box")).toBe(true)
    expect(feed.tasksSignal().get()[1]).toBe(remote)
  })

  it("wakes subscribers on a local change and on a machine push", () => {
    const { orch, tasks, machines } = fakeLocal()
    const feed = new MachineFeed(orch)
    const seen: string[][] = []
    feed.tasksSignal().subscribe(() =>
      seen.push(
        feed
          .tasksSignal()
          .get()
          .map((t) => t.id),
      ),
    )

    tasks.set([task("local-1"), task("local-2")])
    machines.set(push(["box"], [task("box-1")]))
    tasks.set([task("local-2")])
    expect(seen).toEqual([
      ["local-1", "local-2"],
      ["local-1", "local-2", "box-1"],
      ["local-2", "box-1"],
    ])
    expect(feed.tasksSignal().get()).toBe(feed.tasksSignal().get())
  })
})
