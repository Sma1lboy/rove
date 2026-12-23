import { afterEach, describe, expect, test } from "bun:test"
import type { BridgeClient } from "../src/bridge.ts"
import { lastReply, remember, replyAge, requestRemembered } from "../src/lib/remembered.ts"
import { cancelWarmTranscript, inFlightRead, warmTranscript } from "../src/lib/transcript-cache.ts"
import type { AppModel } from "../src/model.ts"
import { allTreeGuides, treeGuides } from "../src/rail/rail-blocks.ts"
import type { NavRow } from "../src/rail/rail.ts"
import { buildFileTree, flattenFileTree, visibleTree } from "../src/sessions/file-tree.ts"
import { createStore } from "../src/store.ts"
import { readSharded } from "../src/transcript/kept.ts"

const origStorage = globalThis.localStorage

afterEach(() => {
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: origStorage })
})

function mockStorage() {
  const data = new Map<string, string>()
  let writes = 0
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        writes++
        data.set(k, v)
      },
      removeItem: (k: string) => void data.delete(k),
    },
  })
  return { data, writes: () => writes }
}

describe("allTreeGuides", () => {
  test("matches per-row treeGuides on nested projects, states, tasks, rounds, and panes", () => {
    const task = (id: string, depth: number): NavRow => ({
      id,
      kind: "task",
      task: { id, label: id, repo: "/r" } as never,
      depth,
    })
    const rows: NavRow[] = [
      { id: "project:/r", kind: "project", repo: "/r", label: "r" },
      task("t1", 1),
      task("t2", 2),
      task("t3", 3),
      task("t4", 3),
      task("t5", 2),
      { id: "state:sub", kind: "state", state: "working", label: "Working", parent: "project:/r" },
      task("t6", 2),
      task("t7", 1),
    ]
    const batch = allTreeGuides(rows)
    for (let i = 0; i < rows.length; i++) {
      const expected = treeGuides(rows, i)
      expect(batch[i] ?? []).toEqual(expected)
    }
  })
})

describe("file-tree split build and flatten", () => {
  test("buildFileTree + flattenFileTree matches visibleTree for expanded directories", () => {
    const files = ["README.md", "src/a.ts", "src/b.ts", "src/nested/c.ts", "pkg/z.ts"]
    const expanded = new Set(["src/", "src/nested/"])
    const tree = buildFileTree(files)
    expect(flattenFileTree(tree, expanded)).toEqual(visibleTree(files, expanded))
    expect(flattenFileTree(tree, new Set(["pkg/"]))).toEqual(visibleTree(files, new Set(["pkg/"])))
  })
})

describe("remembered freshMs and debounced persistence", () => {
  test("requestRemembered serves fresh RAM hits without firing duplicate RPCs", async () => {
    let calls = 0
    const client = {
      request: async () => ({ n: ++calls }),
    } as unknown as BridgeClient
    const first = await requestRemembered<{ n: number }>(client, "review.queue", {}, { freshMs: 10_000 })
    const second = await requestRemembered<{ n: number }>(client, "review.queue", {}, { freshMs: 10_000 })
    expect(first).toEqual({ n: 1 })
    expect(second).toEqual({ n: 1 })
    expect(calls).toBe(1)
    expect(replyAge(client, "review.queue", {})).not.toBeNull()
  })

  test("remember keeps in-memory mirror instant across clients while deferring localStorage writes", () => {
    const storage = mockStorage()
    const a = {} as BridgeClient
    const b = {} as BridgeClient
    remember(a, "review.queue", {}, { prs: [{ number: 42 }], other: 0 })
    expect(storage.writes()).toBe(0)
    expect(lastReply<{ prs: { number: number }[] }>(b, "review.queue", {})?.prs[0]?.number).toBe(42)
  })
})

describe("universal transcript warm prefetch", () => {
  test("a prefetch that fails leaves no error behind", async () => {
    mockStorage()
    const loose: unknown[] = []
    const note = (err: unknown) => void loose.push(err)
    process.on("unhandledRejection", note)
    const client = {
      conn: createStore({ state: "open", hello: null, failures: 0 }),
      request: () => Promise.reject(new Error("deck is not answering")),
    } as unknown as BridgeClient
    const model = {
      client,
      tasks: createStore({ tasks: [{ id: "T-AWAY-1", label: "Away", repo: "/r" }], gates: [] }),
      tabs: createStore({}),
    } as unknown as AppModel
    try {
      warmTranscript(model, "T-AWAY-1", { immediate: true })
      await Bun.sleep(5)
      expect(inFlightRead("T-AWAY-1")).toBeUndefined()
      expect(loose).toEqual([])
    } finally {
      process.off("unhandledRejection", note)
    }
  })

  test("warmTranscript prefetches regular non-bot sessions under taskId key and shares in-flight promise", async () => {
    mockStorage()
    let calls = 0
    const pending = Promise.withResolvers<unknown>()
    const client = {
      conn: createStore({ state: "open", hello: null, failures: 0 }),
      request: () => {
        calls++
        return pending.promise
      },
    } as unknown as BridgeClient
    const model = {
      client,
      tasks: createStore({ tasks: [{ id: "T-REG-1", label: "Regular", repo: "/r" }], gates: [] }),
      tabs: createStore({}),
    } as unknown as AppModel

    warmTranscript(model, "T-REG-1", { immediate: false })
    cancelWarmTranscript("T-REG-1")
    expect(calls).toBe(0)

    warmTranscript(model, "T-REG-1", { immediate: true })
    expect(calls).toBe(1)
    const joined = inFlightRead("T-REG-1")
    expect(joined).toBeDefined()

    pending.resolve({
      source: "history",
      history: {
        firstIndex: 0,
        messages: [{ role: "assistant", timestamp: "2026-12-08T00:00:00Z", blocks: [{ type: "text", text: "hi" }] }],
      },
      cursor: "c1",
      olderCursor: null,
    })
    await joined
    expect(inFlightRead("T-REG-1")).toBeUndefined()
    const saved = readSharded<{ taskId: string }>("rove.web.transcript", "T-REG-1", "rove.web.transcript", () => true)
    expect(saved?.taskId).toBe("T-REG-1")
  })
})
