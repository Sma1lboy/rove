import { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { Orchestrator } from "@sma1lboy/rove-core/orchestrator/core.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { afterEach, describe, expect, it } from "vitest"
import { type DaemonHarness, type RawWireFrame, bootDaemonHarness, waitFor } from "./harness.ts"

type Row = { id: string; title: string; repo: string; status: string; vendor: string; createdAt: number }
const row = (id: string): Row => ({ id, title: id, repo: "/repo", status: "idle", vendor: "claude", createdAt: 1 })

async function boot(rows: Row[]): Promise<{ h: DaemonHarness; set: (next: Row[]) => void }> {
  let current = rows
  let listener: ((snapshot: Row[]) => void) | undefined
  const orchestrator = {
    subscribeTasks: (sink: (snapshot: Row[]) => void) => {
      listener = sink
      sink(current)
      return () => {}
    },
    listTasks: () => current,
    getTask: (id: string) => current.find((t) => t.id === id),
    canCheckpoint: () => false,
    settleProjectRows: async () => {},
  } as unknown as Orchestrator
  const h = await bootDaemonHarness({ orchestrator })
  return {
    h,
    set: (next) => {
      current = next
      listener?.(next)
    },
  }
}

const events = (frames: readonly RawWireFrame[], name: string) => frames.filter((f) => f.name === name)

describe("task list deltas (daemon → client)", () => {
  let h: DaemonHarness
  afterEach(async () => {
    await h.close()
  })

  it("old and new subscribers both track the full list; new ones get one-row deltas", async () => {
    const tasks = Array.from({ length: 50 }, (_, i) => row(`t${i}`))
    const booted = await boot(tasks)
    h = booted.h
    const legacy = await h.rawSocket()
    legacy.request("subscribe", { role: "pane" })
    const wire = await h.rawSocket()
    wire.request("subscribe", { role: "pane", taskDelta: true })
    const orch = new RemoteOrchestrator(h.client(), { role: "pane" })
    await orch.init()
    await wire.nextFrame((f) => f.name === "task.snapshot")

    const full = async (): Promise<SerializedTask[]> =>
      (await h.client().request<{ tasks: SerializedTask[] }>("task.list")).tasks
    const steps: Row[][] = []
    let next = tasks.map((t) => (t.id === "t7" ? { ...t, title: "renamed" } : t))
    steps.push(next)
    next = [...next, row("t50")]
    steps.push(next)
    next = next.filter((t) => t.id !== "t3")
    steps.push(next)
    next = [next[5] as Row, ...next.filter((_, i) => i !== 5)]
    steps.push(next)

    for (const [i, step] of steps.entries()) {
      booted.set(step)
      await waitFor(() => events(legacy.frames, "task.snapshot").length === i + 2)
      await waitFor(() => events(wire.frames, "task.delta").length === i + 1)
      const expected = await full()
      await waitFor(() => JSON.stringify(orch.serializedTasks()) === JSON.stringify(expected))
      expect(orch.serializedTasks()).toEqual(expected)
      expect(orch.listTasks().map((t) => t.id)).toEqual(expected.map((t) => t.id))
      expect((events(legacy.frames, "task.snapshot").at(-1)?.payload as { tasks: SerializedTask[] }).tasks).toEqual(
        expected,
      )
    }

    const first = events(wire.frames, "task.delta")[0]?.payload as { upsert: SerializedTask[]; order?: string[] }
    expect(first.upsert.map((t) => t.id)).toEqual(["t7"])
    expect(first.order).toBeUndefined()
    expect(events(wire.frames, "task.snapshot")).toHaveLength(1)
    expect(events(legacy.frames, "task.delta")).toHaveLength(0)
    orch.dispose()
  })
})

function fakeClient(list: () => { tasks: SerializedTask[]; seq?: number }) {
  let star: ((frame: { name: string; payload: unknown }) => void) | undefined
  const requests: string[] = []
  const client = {
    on: (name: string, handler: (frame: { name: string; payload: unknown }) => void) => {
      if (name === "*") star = handler
      return () => {}
    },
    onLifecycle: () => () => {},
    request: async (name: string) => {
      requests.push(name)
      return list()
    },
  } as unknown as RoveDaemonClient
  return { client, requests, emit: (name: string, payload: unknown) => star?.({ name, payload }) }
}

const wireRow = (id: string, title = id) =>
  ({ ...row(id), title, kind: "task", pinned: false }) as unknown as SerializedTask

describe("task list deltas (client recovery)", () => {
  it("snapshots without a seq (an older daemon) still set the list", () => {
    const fake = fakeClient(() => ({ tasks: [] }))
    const orch = new RemoteOrchestrator(fake.client)
    fake.emit("task.snapshot", { tasks: [wireRow("a"), wireRow("b")] })
    expect(orch.listTasks().map((t) => t.id)).toEqual(["a", "b"])
  })

  it("re-reads the full list on a seq gap and ignores stale deltas", async () => {
    const latest = [wireRow("a", "A3"), wireRow("b")]
    const fake = fakeClient(() => ({ tasks: latest, seq: 7 }))
    const orch = new RemoteOrchestrator(fake.client)
    fake.emit("task.snapshot", { tasks: [wireRow("a"), wireRow("b")], seq: 5 })
    fake.emit("task.delta", { seq: 6, upsert: [wireRow("a", "A1")], remove: [] })
    expect(orch.getTask("a")?.title).toBe("A1")
    expect(fake.requests).toEqual([])

    fake.emit("task.delta", { seq: 8, upsert: [wireRow("b", "B")], remove: [] })
    await waitFor(() => orch.getTask("a")?.title === "A3")
    expect(fake.requests).toEqual(["task.list"])
    expect(orch.serializedTasks()).toEqual(latest)

    fake.emit("task.delta", { seq: 7, upsert: [wireRow("a", "stale")], remove: [] })
    expect(orch.getTask("a")?.title).toBe("A3")
    fake.emit("task.delta", { seq: 8, upsert: [wireRow("b", "B8")], remove: [] })
    expect(orch.getTask("b")?.title).toBe("B8")
    expect(fake.requests).toEqual(["task.list"])
  })
})
