import { afterEach, describe, expect, it, vi } from "vitest"
import type { TaskPtyLike } from "../../src/tui/panes/terminal/pty-types"
import { createLiveEngines } from "../../src/tui/workspace/live-engine"

const pty = (shellPid: number | null): TaskPtyLike => ({ shellPid }) as unknown as TaskPtyLike

const TREE = `
100 1 -zsh
101 100 /bin/sh -c claude_bin="$1"; settings_path="$2"
102 101 /opt/homebrew/bin/claude --model claude-opus-5[1m]
200 1 -zsh
`
const IDLE = `
100 1 -zsh
200 1 -zsh
`

describe("createLiveEngines", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it("identifies the engine under each tab's own shell, and only that tab's", async () => {
    const store = createLiveEngines({
      entries: () => [
        ["a", pty(100)],
        ["b", pty(200)],
      ],
      snapshot: async () => TREE,
    })
    await store.probe()
    expect(store.get("a")).toBe("claude")
    expect(store.get("b")).toBeNull()
    store.dispose()
  })

  it("releases the identity when the engine exits back to the prompt", async () => {
    let tree = TREE
    const store = createLiveEngines({
      entries: () => [["a", pty(100)]],
      snapshot: async () => tree,
      releaseAfterMisses: 1,
    })
    await store.probe()
    expect(store.get("a")).toBe("claude")

    tree = IDLE
    let notified = 0
    store.subscribe(() => notified++)
    await store.probe()
    expect(store.get("a")).toBeNull()
    expect(notified).toBe(1)
    store.dispose()
  })

  it("debounces the OFF edge: one engine-free walk holds, consecutive misses release", async () => {
    let tree = TREE
    const store = createLiveEngines({
      entries: () => [["a", pty(100)]],
      snapshot: async () => tree,
      releaseAfterMisses: 2,
    })
    await store.probe()
    expect(store.get("a")).toBe("claude")

    tree = IDLE
    await store.probe()
    expect(store.get("a")).toBe("claude")

    tree = TREE
    await store.probe()
    expect(store.get("a")).toBe("claude")
    tree = IDLE
    await store.probe()
    expect(store.get("a")).toBe("claude")

    await store.probe()
    expect(store.get("a")).toBeNull()
    store.dispose()
  })

  it("probes aux (host-inventory) pids the local registry doesn't know", async () => {
    const store = createLiveEngines({
      entries: () => [],
      snapshot: async () => TREE,
      releaseAfterMisses: 1,
    })
    store.setAuxPids(new Map([["t1::tab-2", 100]]))
    await store.probe()
    expect(store.get("t1::tab-2")).toBe("claude")
    expect(store.resolve("t1::tab-2")).toBe("claude")

    store.setAuxPids(new Map())
    await store.probe()
    expect(store.resolve("t1::tab-2")).toBeUndefined()
    store.dispose()
  })

  it("drops identity for a PTY that vanished or never spawned a child", async () => {
    let live: readonly (readonly [string, TaskPtyLike])[] = [["a", pty(100)]]
    const store = createLiveEngines({ entries: () => live, snapshot: async () => TREE })
    await store.probe()
    expect(store.get("a")).toBe("claude")

    live = [["a", pty(null)]]
    await store.probe()
    expect(store.get("a")).toBeNull()

    live = []
    await store.probe()
    expect(store.get("a")).toBeNull()
    store.dispose()
  })

  it("resolve() is tri-state: vendor / confirmed-none / can't-look", async () => {
    let tree = TREE
    let live: readonly (readonly [string, TaskPtyLike])[] = [
      ["a", pty(100)],
      ["b", pty(200)],
      ["c", pty(null)],
    ]
    const store = createLiveEngines({ entries: () => live, snapshot: async () => tree, releaseAfterMisses: 1 })
    await store.probe()
    expect(store.resolve("a")).toBe("claude")
    expect(store.resolve("b")).toBeNull()
    expect(store.resolve("c")).toBeUndefined()
    expect(store.resolve("never-seen")).toBeUndefined()

    tree = IDLE
    await store.probe()
    expect(store.resolve("a")).toBeNull()

    live = []
    await store.probe()
    expect(store.resolve("a")).toBeUndefined()
    store.dispose()
  })

  it("keeps the last identity when ps fails — never guesses", async () => {
    const store = createLiveEngines({
      entries: () => [["a", pty(100)]],
      snapshot: vi
        .fn<() => Promise<string>>()
        .mockResolvedValueOnce(TREE)
        .mockRejectedValue(new Error("ps: cannot fork")),
    })
    await store.probe()
    await store.probe()
    expect(store.get("a")).toBe("claude")
    store.dispose()
  })

  it("skips the ps walk on ticks where no tab printed, but still sees an engine that starts", async () => {
    vi.useFakeTimers()
    let tree = IDLE
    let lastOut: number | null = 1
    let walks = 0
    const tab = { shellPid: 100, lastOutputAtMs: () => lastOut } as unknown as TaskPtyLike
    const store = createLiveEngines({
      entries: () => [["a", tab]],
      snapshot: async () => {
        walks++
        return tree
      },
      intervalMs: 1000,
      maxQuietSkipMs: 5000,
    })
    await vi.advanceTimersByTimeAsync(1000)
    await vi.advanceTimersByTimeAsync(3000)
    expect(walks).toBe(1)

    tree = TREE
    lastOut = 2
    await vi.advanceTimersByTimeAsync(1000)
    expect(walks).toBe(2)
    expect(store.get("a")).toBe("claude")

    tree = IDLE
    await vi.advanceTimersByTimeAsync(5000)
    expect(walks).toBe(3)
    store.dispose()
  })
})
