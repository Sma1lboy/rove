import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { AttentionInboxStore, MAX_EPISODES } from "@sma1lboy/rove-daemon/daemon/stores/attention-inbox.ts"
import { afterEach, describe, expect, it } from "vitest"

describe("daemon attention inbox", () => {
  let dir: string | null = null

  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true })
    dir = null
  })

  async function create(now: number | (() => number) = 100): Promise<{
    store: AttentionInboxStore
    path: string
    bus: DaemonEventBus
  }> {
    dir = await mkdtemp(join(tmpdir(), "rove-attention-inbox-"))
    const path = join(dir, "attention-inbox.json")
    const bus = new DaemonEventBus()
    const store = new AttentionInboxStore(path, bus, () => (typeof now === "function" ? now() : now))
    await store.init()
    return { store, path, bus }
  }

  async function seed(count: number, firstAt: number): Promise<string> {
    dir = await mkdtemp(join(tmpdir(), "rove-attention-inbox-"))
    const path = join(dir, "attention-inbox.json")
    const items = Array.from({ length: count }, (_, i) => ({
      taskId: `task-${i}`,
      tabId: "tab-1",
      state: "turn_complete",
      unread: true,
      at: firstAt + i,
    }))
    await writeFile(path, JSON.stringify({ version: 1, items }), "utf8")
    return path
  }

  it("updates that arrive together share one write and one publish, and each still gets its own answer", async () => {
    const { store, path, bus } = await create()
    for (let i = 0; i < 61; i++) await store.record(`t${i}`, "turn-complete", undefined, "tab-1")
    let published = 0
    bus.onPublish(() => published++)
    const answers = await Promise.all([
      ...Array.from({ length: 61 }, (_, i) => store.markRead(`t${i}`, "tab-1", 100)),
      store.markRead("nobody", "tab-1", 100),
    ])
    expect(answers).toEqual([...Array(61).fill(true), false])
    expect(published).toBe(1)
    const saved = JSON.parse(await readFile(path, "utf8")) as { items: { unread: boolean }[] }
    expect(saved.items.filter((item) => item.unread)).toEqual([])
  })

  it("a failed shared write rejects every update in it and leaves none of them showing", async () => {
    const { store, path } = await create()
    await store.record("t1", "turn-complete", undefined, "tab-1")
    const before = store.snapshot()
    await rm(path)
    await mkdir(join(path, "in-the-way"), { recursive: true })
    const results = await Promise.allSettled([
      store.record("t2", "turn-complete", undefined, "tab-1"),
      store.markRead("t1", "tab-1", 100),
    ])
    expect(results.map((r) => r.status)).toEqual(["rejected", "rejected"])
    expect(store.snapshot()).toEqual(before)
  })

  it("persists attention episodes and replays the full snapshot", async () => {
    const { store, path, bus } = await create(123)
    const snapshots: unknown[] = []
    bus.onPublish((event) => snapshots.push(event.payload))

    await store.record("task-1", "turn-complete", undefined, "tab-2")

    expect(store.snapshot()).toEqual([
      { taskId: "task-1", tabId: "tab-2", state: "turn_complete", unread: true, at: 123 },
    ])
    expect(snapshots.at(-1)).toEqual({ items: store.snapshot() })
    expect(JSON.parse(await readFile(path, "utf8"))).toEqual({ version: 1, items: store.snapshot() })

    const reloaded = new AttentionInboxStore(path, new DaemonEventBus(), () => 999)
    await reloaded.init()
    expect(reloaded.snapshot()).toEqual(store.snapshot())
  })

  it("removes only on a newer turn-start for the same task and tab", async () => {
    const { store } = await create()
    await store.record("task-1", "awaiting-input", { waiting: "permission" }, "tab-1")

    await store.record("task-1", "session-end", undefined, "tab-1")
    await store.record("task-1", "turn-start", undefined, "tab-2")
    expect(store.snapshot()).toHaveLength(1)

    await store.record("task-1", "turn-start", undefined, "tab-1")
    expect(store.snapshot()).toEqual([])
  })

  it("manual deletion dismisses one episode but a later episode returns", async () => {
    const { store } = await create()
    await store.record("task-1", "turn-failed", { failure: "other", note: "boom" }, "tab-1")

    expect(await store.deleteEpisode("task-1", "tab-1")).toBe(true)
    expect(store.snapshot()).toEqual([])
    expect(await store.deleteEpisode("task-1", "tab-1")).toBe(false)

    await store.record("task-1", "turn-complete", undefined, "tab-1")
    expect(store.snapshot()).toEqual([
      { taskId: "task-1", tabId: "tab-1", state: "turn_complete", unread: true, at: 100 },
    ])
  })

  it("keeps a read episode on open and ignores a stale open after a replacement", async () => {
    let now = 100
    const { store, path } = await create(() => now)
    await store.record("task-1", "turn-complete", undefined, "tab-1")

    expect(await store.markRead("task-1", "tab-1", 100)).toBe(true)
    expect(store.snapshot()[0]).toMatchObject({ unread: false })
    const key = "task-1\0tab-1"
    await store.update(key, 100, "later")
    const restarted = new AttentionInboxStore(path, new DaemonEventBus())
    await restarted.init()
    await restarted.recordRestored([{ taskId: "task-1", tabId: "tab-1", generation: "new" }])
    await restarted.record("task-1", "turn-complete", undefined, "tab-1", 100)
    expect(restarted.snapshot()).toMatchObject([{ unread: false, later: true }])
    await restarted.update(key, 100, "restore")
    expect(restarted.snapshot()[0]?.later).toBeFalsy()

    now = 200
    await store.record("task-1", "turn-failed", { failure: "other" }, "tab-1")
    expect(await store.markRead("task-1", "tab-1", 100)).toBe(false)
    expect(await store.update(key, 100, "handle")).toBeNull()
    expect(store.snapshot()[0]).toMatchObject({ at: 200, unread: true })
    expect(store.snapshot()[0]?.later).toBeFalsy()

    const reloaded = new AttentionInboxStore(path, new DaemonEventBus())
    await reloaded.init()
    expect(reloaded.snapshot()[0]).toMatchObject({ at: 200 })
  })

  it("replaces a stale episode with the fresh one at the latest position", async () => {
    let now = 100
    const { store } = await create(() => now)
    await store.record("task-1", "turn-complete", undefined, "tab-1")
    now = 150
    await store.record("task-2", "turn-complete", undefined, "tab-1")

    now = 200
    await store.record("task-1", "awaiting-input", { waiting: "permission" }, "tab-1")
    const snapshot = store.snapshot()
    expect(snapshot).toHaveLength(2)
    expect(snapshot.map((item) => [item.taskId, item.at])).toEqual([
      ["task-2", 150],
      ["task-1", 200],
    ])
    expect(snapshot[1]).toMatchObject({ state: "permission_needed" })
  })

  it("keeps closed-tab episodes but cascades an explicit task deletion", async () => {
    const { store } = await create()
    await store.record("task-1", "turn-complete", undefined, "tab-1")
    await store.record("task-1", "session-end", undefined, "tab-1")
    await store.record("task-2", "turn-complete", undefined, "tab-1")

    await store.deleteTask("task-1")

    expect(store.snapshot().map((item) => item.taskId)).toEqual(["task-2"])
  })

  it("prunes the oldest episodes past the retention cap", async () => {
    const path = await seed(MAX_EPISODES, 1000)
    let now = 1000 + MAX_EPISODES
    const store = new AttentionInboxStore(path, new DaemonEventBus(), () => now)
    await store.init()
    for (let i = MAX_EPISODES; i < MAX_EPISODES + 10; i++) {
      await store.record(`task-${i}`, "turn-complete", undefined, "tab-1")
      now += 1
    }
    const snapshot = store.snapshot()
    expect(snapshot).toHaveLength(MAX_EPISODES)
    expect(snapshot[0]).toMatchObject({ taskId: "task-10" })
    expect(snapshot.at(-1)).toMatchObject({ taskId: `task-${MAX_EPISODES + 9}` })

    const reloaded = new AttentionInboxStore(path, new DaemonEventBus())
    await reloaded.init()
    expect(reloaded.snapshot()).toHaveLength(MAX_EPISODES)
    expect(reloaded.snapshot()[0]).toMatchObject({ taskId: "task-10" })
  })

  it("classifies waiting, rate limits, billing failures, and other failures", async () => {
    const { store } = await create()
    await store.record("task-1", "awaiting-input", { waiting: "input" }, "tab-1")
    await store.record("task-1", "turn-failed", { failure: "rate_limit" }, "tab-2")
    await store.record("task-1", "turn-failed", { failure: "billing" }, "tab-3")
    await store.record("task-1", "turn-failed", { failure: "other" }, "tab-4")

    expect(Object.fromEntries(store.snapshot().map((item) => [item.tabId, item.state]))).toEqual({
      "tab-1": "permission_needed",
      "tab-2": "rate_limited",
      "tab-3": "error",
      "tab-4": "error",
    })
  })

  it("boots with an empty Inbox when the persisted JSON is corrupt", async () => {
    dir = await mkdtemp(join(tmpdir(), "rove-attention-inbox-corrupt-"))
    const path = join(dir, "attention-inbox.json")
    await writeFile(path, "{not-json", "utf8")
    const bus = new DaemonEventBus()
    const store = new AttentionInboxStore(path, bus)

    await expect(store.init()).resolves.toBeUndefined()
    expect(store.snapshot()).toEqual([])
    expect(bus.snapshot()).toContainEqual({ channel: "attention.inbox", payload: { items: [] } })
  })

  it("refuses to overwrite a file it could not READ, instead of publishing an empty queue", async () => {
    dir = await mkdtemp(join(tmpdir(), "rove-attention-inbox-unreadable-"))
    const path = join(dir, "attention-inbox.json")
    await mkdir(path)
    const bus = new DaemonEventBus()
    const store = new AttentionInboxStore(path, bus)

    await expect(store.init()).rejects.toThrow(/EISDIR/)
    expect(bus.snapshot().find((event) => event.channel === "attention.inbox")).toBeUndefined()
    await expect(store.record("task-1", "turn-complete", undefined, "tab-1")).rejects.toThrow(/never loaded/)
    expect((await stat(path)).isDirectory()).toBe(true)
  })

  it("keeps memory unchanged when an atomic write fails", async () => {
    dir = await mkdtemp(join(tmpdir(), "rove-attention-inbox-blocked-"))
    const blocker = join(dir, "not-a-directory")
    await writeFile(blocker, "blocked", "utf8")
    const store = new AttentionInboxStore(join(blocker, "attention-inbox.json"), new DaemonEventBus())
    await store.init()

    await expect(store.record("task-1", "turn-complete", undefined, "tab-1")).rejects.toThrow()
    expect(store.snapshot()).toEqual([])
  })

  it("keeps task deletion live when Inbox cleanup fails", async () => {
    const { store } = await create()
    store.deleteTask = async () => {
      throw new Error("disk full")
    }

    await expect(store.deleteTaskBestEffort("task-1")).resolves.toBeUndefined()
  })

  it("leaves out a hidden task's stored and projected rows until the task is back", async () => {
    const { store } = await create()
    await store.record("gone", "turn-complete", undefined, "tab-1")
    await store.record("here", "turn-complete", undefined, "tab-1")
    const gate = { taskId: "gone", tabId: "tab-1", state: "decision_needed", unread: true, at: 1 } as const
    store.setProjection(() => [gate])
    let archived = true
    store.setHidden((taskId) => archived && taskId === "gone")

    expect(store.snapshot().map((item) => item.taskId)).toEqual(["here"])
    archived = false
    expect(store.snapshot().map((item) => item.taskId)).toEqual(["gone", "gone", "here"])
  })
})
