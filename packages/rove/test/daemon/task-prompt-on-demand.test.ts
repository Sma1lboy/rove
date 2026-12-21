import { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { EngineHistoryReader } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { taskSessionId } from "@sma1lboy/rove-core/engine/history/task-transcript.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { type ClientState, broadcastTaskDelta } from "@sma1lboy/rove-daemon/daemon/runtime/client-connection.ts"
import { afterEach, describe, expect, it, vi } from "vitest"
import { type DaemonHarness, bootDaemonHarness, fakeOrchestrator, waitFor } from "./harness.ts"

const BRIEF = "Fix the login redirect.\n\nKeep the old route.\n"
type Row = { id: string; title: string; repo: string; vendor: string; prompt?: string }
const rows = (title = "a"): Row[] => [
  { id: "a", title, repo: "/r", vendor: "claude", prompt: BRIEF },
  { id: "empty", title: "empty", repo: "/r", vendor: "claude", prompt: "" },
  { id: "none", title: "none", repo: "/r", vendor: "claude" },
]
type Wire = { tasks: SerializedTask[]; upsert: SerializedTask[] }
const prompts = (list: readonly SerializedTask[]) => list.map((t) => [t.id, t.prompt, t.hasPrompt])
const FULL = [
  ["a", BRIEF, undefined],
  ["empty", "", undefined],
  ["none", undefined, undefined],
]
const LEAN = [
  ["a", undefined, true],
  ["empty", undefined, true],
  ["none", undefined, undefined],
]

let h: DaemonHarness | undefined
afterEach(async () => {
  await h?.close()
  h = undefined
})

async function boot() {
  let current = rows()
  let publish: (next: Row[]) => void = () => {}
  h = await bootDaemonHarness({
    orchestrator: fakeOrchestrator({
      subscribeTasks: (sink: (next: Row[]) => void) => {
        publish = sink
        sink(current)
        return () => {}
      },
      listTasks: () => current,
      getTask: (id: string) => current.find((t) => t.id === id),
    }),
  })
  const rename = (title: string) => {
    current = rows(title)
    publish(current)
  }
  return { h, rename }
}

describe("task prompts are fetched on demand", () => {
  it("clients that never heard of the flag still get every prompt", async () => {
    const { h, rename } = await boot()
    const plain = await h.rawSocket()
    plain.request("hello", {}, "hello")
    plain.request("subscribe", { role: "pane", taskPrompts: false })
    const delta = await h.rawSocket()
    delta.request("subscribe", { role: "pane", taskDelta: true })
    const of = async (wire: typeof plain, match: { name?: string; id?: string }) =>
      (await wire.nextFrame((f) => Object.entries(match).every(([k, v]) => f[k as "name"] === v))).payload as Wire
    expect(prompts((await of(plain, { id: "hello" })).tasks)).toEqual(FULL)
    expect(prompts((await of(plain, { name: "task.snapshot" })).tasks)).toEqual(FULL)
    expect(prompts((await of(delta, { name: "task.snapshot" })).tasks)).toEqual(FULL)
    rename("b")
    expect(prompts((await of(delta, { name: "task.delta" })).upsert)).toEqual([["a", BRIEF, undefined]])
  })

  it("a current client holds no prompt text, knows which tasks have one, and reads it when asked", async () => {
    const { h, rename } = await boot()
    const client = h.client()
    const request = vi.spyOn(client, "request")
    const orch = new RemoteOrchestrator(client, { role: "pane" })
    await orch.init()
    expect(await request.mock.results[0]?.value).not.toHaveProperty("tasks")
    expect(prompts(orch.serializedTasks())).toEqual(LEAN)
    expect(orch.listTasks().map((t) => t.hasPrompt)).toEqual([true, true, undefined])
    expect(await orch.taskPrompt("a")).toBe(BRIEF)
    expect(await orch.taskPrompt("empty")).toBe("")

    rename("b")
    await waitFor(() => orch.getTask("a")?.title === "b")
    expect(prompts(orch.serializedTasks())).toEqual(LEAN)
    orch.dispose()
  })

  it("re-reading the list after a missed delta stays free of prompts", async () => {
    const { h } = await boot()
    const list = await h.client().request<Wire>("task.list", { published: true, taskPrompts: false })
    expect(prompts(list.tasks)).toEqual(LEAN)
    expect(prompts((await h.client().request<Wire>("task.list", { published: true })).tasks)).toEqual(FULL)
  })

  it("a client that fell behind gets the replacement snapshot in the form it asked for", () => {
    const task = { id: "a", title: "a", prompt: BRIEF } as SerializedTask
    const sent: Record<string, Wire> = {}
    const client = (name: string, taskPrompts: boolean) =>
      ({
        subscribed: true,
        taskDelta: true,
        taskPrompts,
        channels: null,
        writer: {
          writeDelta: (_line: string, _key: string, snapshot: () => string) => {
            sent[name] = JSON.parse(snapshot()).payload
          },
        },
      }) as unknown as ClientState
    broadcastTaskDelta(
      new Set([client("lean", false), client("full", true)]),
      { seq: 2, upsert: [task], remove: [] },
      { seq: 2, tasks: [task] },
    )
    expect(prompts(sent.lean?.tasks ?? [])).toEqual([["a", undefined, true]])
    expect(prompts(sent.full?.tasks ?? [])).toEqual([["a", BRIEF, undefined]])
  })

  it("against an older daemon the prompts simply arrive with the list", async () => {
    let emit: (frame: { name: string; payload: unknown }) => void = () => {}
    const tasks = rows()
    const old = {
      on: (_name: string, handler: typeof emit) => {
        emit = handler
        return () => {}
      },
      onLifecycle: () => () => {},
      request: async () => ({ tasks }),
      subscribe: async () => emit({ name: "task.snapshot", payload: { tasks, seq: 1 } }),
      close: () => {},
    } as unknown as RoveDaemonClient
    const orch = new RemoteOrchestrator(old, { role: "pane" })
    await orch.init()
    expect(prompts(orch.serializedTasks())).toEqual(FULL)
    expect(orch.getTask("a")?.prompt).toBe(BRIEF)
    emit({ name: "task.delta", payload: { seq: 2, upsert: [rows("b")[0]], remove: [] } })
    expect(orch.getTask("a")).toMatchObject({ title: "b", prompt: BRIEF })
    orch.dispose()
  })

  it("another machine's task list keeps its prompts, because older windows read them from it", async () => {
    const { h } = await boot()
    const orch = new RemoteOrchestrator(h.client(), { role: "gui", expectForeignHome: true })
    await orch.init()
    expect(prompts(orch.serializedTasks())).toEqual(FULL)
    orch.dispose()
  })

  it("matching a session by its first message loads the prompt, and only when it is needed", async () => {
    const matchSession = vi.fn(async (_dir: string, origin: { prompt?: string }) => origin.prompt ?? null)
    const loadPrompt = vi.fn(async () => BRIEF)
    const origin = { createdAt: "2026-12-21T00:00:00Z", staleSessionId: "old", loadPrompt }
    const matching = { matchSession } as unknown as EngineHistoryReader
    expect(await taskSessionId(matching, "/w", origin, "tab-1")).toBe(BRIEF)
    expect(matchSession.mock.calls[0]?.[1]).toMatchObject({ staleSessionId: "old", prompt: BRIEF })
    expect(await taskSessionId(matching, "/w", origin, "tab-2")).toBeNull()
    const listing = { listSessionIdsForWorktree: async () => ["s1"] } as unknown as EngineHistoryReader
    expect(await taskSessionId(listing, "/w", origin)).toBe("s1")
    expect(loadPrompt).toHaveBeenCalledTimes(1)
  })
})
