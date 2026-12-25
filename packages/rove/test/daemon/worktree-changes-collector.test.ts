import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { WorktreeChanges } from "@sma1lboy/rove-client/worktree/worktree-changes.ts"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import type { WorktreeChangesPayload } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import {
  WORKTREE_CHANGES_PUBLISH_DELAY_MS,
  WorktreeChangesCollector,
  parseAheadBehind,
  trackedWorktreePaths,
} from "@sma1lboy/rove-daemon/daemon/worktree/worktree-changes-collector.ts"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

function task(over: Omit<Partial<Task>, "id"> & { id: string }): Task {
  const { id, ...rest } = over
  return {
    id: toTaskId(id),
    title: id,
    repo: "/repo",
    branch: id,
    worktreePath: `/wt/${id}`,
    status: "backlog",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...rest,
  } as Task
}

const FAST = { timeoutMs: 1_000, slowRetryMs: 1_000, minIntervalMs: 0, durationFactor: 0 }
let moves = 0
const alwaysMoved = () => `move-${++moves}`

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}

function harness(initialTasks: Task[], counts: Record<string, WorktreeChanges>) {
  let tasks = initialTasks
  const bus = new DaemonEventBus()
  const published: WorktreeChangesPayload[] = []
  bus.onPublish((event) => {
    if (event.channel === "worktree.changes") published.push(event.payload as WorktreeChangesPayload)
  })
  const runs: string[] = []
  const collector = new WorktreeChangesCollector({ listTasks: () => tasks }, bus, {
    cadence: FAST,
    publishDelayMs: 0,
    probe: alwaysMoved,
    run: async (worktreePath) => {
      runs.push(worktreePath)
      const value = counts[worktreePath]
      if (!value) throw new Error("git status failed")
      return value
    },
  })
  const setTasks = (next: Task[]): void => {
    tasks = next
  }
  return { collector, published, runs, counts, setTasks }
}

describe("trackedWorktreePaths", () => {
  test("excludes remote projects and empty worktrees; dedupes shared paths", () => {
    const tasks = [
      task({ id: "a" }),
      task({ id: "remote", repo: "ssh://dev@build-box", worktreePath: "/remote/wt/remote" }),
      task({ id: "backlog", worktreePath: "" }),
      task({ id: "main1", kind: "dir", repo: "/repo", worktreePath: "/repo" }),
      task({ id: "main2", kind: "dir", repo: "/repo", worktreePath: "/repo" }),
    ]
    expect([...trackedWorktreePaths(tasks).keys()].sort()).toEqual(["/repo", "/wt/a"])
  })

  test("skips archived sessions unless a live session shares the path", () => {
    const paths = trackedWorktreePaths([
      task({ id: "old", archived: true }),
      task({ id: "shared", archived: true, worktreePath: "/wt/live" }),
      task({ id: "live" }),
    ])
    expect([...paths.keys()]).toEqual(["/wt/live"])
  })

  test("carries each path's recorded base ref, and the first task that has one wins", () => {
    const tasks = [
      task({ id: "main", kind: "dir", repo: "/repo", worktreePath: "/repo" }),
      task({ id: "based", repo: "/repo", worktreePath: "/repo", baseRef: "release/2.x" }),
      task({ id: "a", baseRef: "origin/main" }),
      task({ id: "none" }),
    ]
    const tracked = trackedWorktreePaths(tasks)
    expect(tracked.get("/repo")).toBe("release/2.x")
    expect(tracked.get("/wt/a")).toBe("origin/main")
    expect(tracked.has("/wt/none")).toBe(true)
    expect(tracked.get("/wt/none")).toBeUndefined()
  })

  test("a multi-repo task tracks every repo's worktree with that repo's own base ref", () => {
    const tasks = [
      task({
        id: "multi",
        baseRef: "origin/main",
        extraRepos: [
          { name: "api", repo: "/api", branch: "multi", worktreePath: "/wt/multi-api", baseRef: "origin/develop" },
          { name: "web", repo: "/web", branch: "multi", worktreePath: "", baseRef: "origin/main" },
          { name: "far", repo: "ssh://box/far", branch: "multi", worktreePath: "/remote/far" },
        ],
      }),
    ]
    const tracked = trackedWorktreePaths(tasks)
    expect([...tracked.keys()].sort()).toEqual(["/wt/multi", "/wt/multi-api"])
    expect(tracked.get("/wt/multi")).toBe("origin/main")
    expect(tracked.get("/wt/multi-api")).toBe("origin/develop")
  })
})

describe("WorktreeChangesCollector", () => {
  test("publishes only when counts actually changed", async () => {
    const { collector, published, counts } = harness([task({ id: "a" })], { "/wt/a": { added: 1, deleted: 0 } })
    collector.tick()
    await settle()
    expect(published.length).toBe(1)

    collector.tick()
    await settle()
    expect(published.length).toBe(1)

    counts["/wt/a"] = { added: 3, deleted: 0 }
    collector.tick()
    await settle()
    expect(published.length).toBe(2)
    expect(published.at(-1)).toEqual({ changes: { "/wt/a": { added: 3, deleted: 0 } } })
  })

  test("drops a deleted task's entry from the published map", async () => {
    const { collector, published, setTasks } = harness([task({ id: "a" }), task({ id: "b" })], {
      "/wt/a": { added: 1, deleted: 0 },
      "/wt/b": { added: 2, deleted: 2 },
    })
    collector.tick()
    await settle()
    expect(Object.keys(published.at(-1)?.changes ?? {}).sort()).toEqual(["/wt/a", "/wt/b"])

    setTasks([task({ id: "a" })])
    collector.tick()
    await settle()
    expect(published.at(-1)).toEqual({ changes: { "/wt/a": { added: 1, deleted: 0 } } })
  })

  test("a warm-up burst of first results reaches clients as one push", async () => {
    vi.useFakeTimers()
    try {
      const tasks = Array.from({ length: 20 }, (_, i) => task({ id: `w${i}` }))
      const releases: Array<(v: WorktreeChanges) => void> = []
      const bus = new DaemonEventBus()
      const published: WorktreeChangesPayload[] = []
      bus.onPublish((event) => published.push(event.payload as WorktreeChangesPayload))
      const collector = new WorktreeChangesCollector({ listTasks: () => tasks }, bus, {
        cadence: FAST,
        run: () => new Promise((r) => releases.push(r)),
      })
      for (let released = 0; released < 20; ) {
        collector.tick()
        for (const release of releases.splice(0)) {
          release({ added: 1, deleted: 0 })
          released++
          await vi.advanceTimersByTimeAsync(10)
        }
      }
      await vi.advanceTimersByTimeAsync(WORKTREE_CHANGES_PUBLISH_DELAY_MS)
      expect(published).toHaveLength(1)
      expect(Object.keys(published[0]?.changes ?? {})).toHaveLength(20)
      collector.stop()
    } finally {
      vi.useRealTimers()
    }
  })

  test("dedupes in-flight runs — a tick landing mid-status starts nothing", async () => {
    let release: ((v: WorktreeChanges) => void) | undefined
    const bus = new DaemonEventBus()
    const runs: string[] = []
    const collector = new WorktreeChangesCollector({ listTasks: () => [task({ id: "a" })] }, bus, {
      cadence: FAST,
      publishDelayMs: 0,
      run: (worktreePath) => {
        runs.push(worktreePath)
        return new Promise((r) => {
          release = r
        })
      },
    })
    collector.tick()
    collector.tick()
    collector.tick()
    expect(runs).toEqual(["/wt/a"])
    release?.({ added: 0, deleted: 0 })
    await settle()
  })

  test("a run completing after its task was pruned does not resurrect the entry", async () => {
    let release: ((v: WorktreeChanges) => void) | undefined
    const tasks = { current: [task({ id: "a" })] }
    const bus = new DaemonEventBus()
    const published: WorktreeChangesPayload[] = []
    bus.onPublish((event) => published.push(event.payload as WorktreeChangesPayload))
    const collector = new WorktreeChangesCollector({ listTasks: () => tasks.current }, bus, {
      cadence: FAST,
      publishDelayMs: 0,
      run: () =>
        new Promise((r) => {
          release = r
        }),
    })
    collector.tick()
    tasks.current = []
    collector.tick()
    release?.({ added: 5, deleted: 5 })
    await settle()
    expect(published).toEqual([])
  })

  test("pauses entirely while hasSubscribers is false, resumes when true", async () => {
    let subscribed = false
    const bus = new DaemonEventBus()
    const published: WorktreeChangesPayload[] = []
    bus.onPublish((event) => published.push(event.payload as WorktreeChangesPayload))
    const runs: string[] = []
    const collector = new WorktreeChangesCollector({ listTasks: () => [task({ id: "a" })] }, bus, {
      cadence: FAST,
      publishDelayMs: 0,
      hasSubscribers: () => subscribed,
      run: async (worktreePath) => {
        runs.push(worktreePath)
        return { added: 1, deleted: 0 }
      },
    })

    collector.tick()
    await settle()
    expect(runs).toEqual([])
    expect(published).toEqual([])

    subscribed = true
    collector.tick()
    await settle()
    expect(runs).toEqual(["/wt/a"])
    expect(published.at(-1)).toEqual({ changes: { "/wt/a": { added: 1, deleted: 0 } } })
  })
})

describe("the behind-base count", () => {
  test("hands the recorded base ref to the runner, and republishes when only it changed", async () => {
    const bus = new DaemonEventBus()
    const published: WorktreeChangesPayload[] = []
    bus.onPublish((event) => published.push(event.payload as WorktreeChangesPayload))
    const seenBaseRefs: (string | undefined)[] = []
    let behind = 0
    const collector = new WorktreeChangesCollector(
      { listTasks: () => [task({ id: "a", baseRef: "release/2.x" })] },
      bus,
      {
        cadence: FAST,
        publishDelayMs: 0,
        probe: alwaysMoved,
        run: async (_path, _signal, baseRef) => {
          seenBaseRefs.push(baseRef)
          return { added: 1, deleted: 0, behind }
        },
      },
    )
    collector.tick()
    await settle()
    expect(seenBaseRefs).toEqual(["release/2.x"])
    expect(published.at(-1)?.changes["/wt/a"]).toEqual({ added: 1, deleted: 0, behind: 0 })

    behind = 3
    collector.tick()
    await settle()
    expect(published.at(-1)?.changes["/wt/a"]).toEqual({ added: 1, deleted: 0, behind: 3 })
    expect(published).toHaveLength(2)

    collector.tick()
    await settle()
    expect(published).toHaveLength(2)
  })
})

describe("parseAheadBehind", () => {
  test("reads the left half as behind and the right half as ahead", () => {
    expect(parseAheadBehind("3\t7\n")).toEqual({ behind: 3, ahead: 7 })
  })

  test("a half-read line yields nothing rather than a guess", () => {
    expect(parseAheadBehind("3")).toBeNull()
    expect(parseAheadBehind("3\t-1")).toBeNull()
    expect(parseAheadBehind("")).toBeNull()
    expect(parseAheadBehind("a\tb")).toBeNull()
  })
})

describe("a worktree whose git status fails", () => {
  test("is published as unreadable, not omitted, and never blocks the readable ones", async () => {
    const { collector, published } = harness([task({ id: "ok" }), task({ id: "broken" })], {
      "/wt/ok": { added: 3, deleted: 1 },
    })
    collector.tick()
    await settle()

    const last = published.at(-1)
    expect(last?.changes["/wt/ok"]).toEqual({ added: 3, deleted: 1 })
    expect(last?.changes["/wt/broken"]).toBeUndefined()
    expect(last?.unreadable).toEqual(["/wt/broken"])
  })

  test("omits the field entirely when everything read cleanly", async () => {
    const { collector, published } = harness([task({ id: "ok" })], { "/wt/ok": { added: 1, deleted: 0 } })
    collector.tick()
    await settle()
    expect(published.at(-1)?.unreadable).toBeUndefined()
  })

  test("does NOT overwrite counts that once read cleanly", async () => {
    const h = harness([task({ id: "a" })], { "/wt/a": { added: 4, deleted: 0 } })
    h.collector.tick()
    await settle()
    const before = h.published.length

    h.counts["/wt/a"] = undefined as unknown as WorktreeChanges
    h.collector.tick()
    await settle()
    expect(h.published.length).toBe(before)
    expect(h.published.at(-1)?.changes["/wt/a"]).toEqual({ added: 4, deleted: 0 })
    expect(h.published.at(-1)?.unreadable).toBeUndefined()
  })
})

describe("a session whose folder is outside git", () => {
  let root = ""
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "rove-plain-"))
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  const at = (path: string) => harness([task({ id: "a", worktreePath: path })], {})
  const once = async (h: ReturnType<typeof harness>) => {
    h.collector.tick()
    await settle()
    return h.published.at(-1)
  }

  test("is told apart, and git is not asked again until a repository is there", async () => {
    const folder = join(root, "notes")
    mkdirSync(folder)
    const h = at(folder)
    expect(await once(h)).toEqual({ changes: {}, unreadable: [folder], noRepo: [folder] })
    await once(h)
    expect(h.runs).toHaveLength(1)

    mkdirSync(join(root, ".git"))
    h.counts[folder] = { added: 1, deleted: 0 }
    expect(await once(h)).toEqual({ changes: { [folder]: { added: 1, deleted: 0 } } })
  })

  test("a failed read inside a repository, or of a missing folder, says nothing about git", async () => {
    mkdirSync(join(root, ".git"))
    mkdirSync(join(root, "sub"))
    for (const path of [root, join(root, "sub"), join(root, "missing")])
      expect(await once(at(path))).toEqual({ changes: {}, unreadable: [path] })
  })

  test("a repository whose .git is removed stops showing its last counts", async () => {
    mkdirSync(join(root, ".git"))
    const h = at(root)
    h.counts[root] = { added: 2, deleted: 0 }
    await once(h)
    rmSync(join(root, ".git"), { recursive: true })
    Reflect.deleteProperty(h.counts, root)
    expect(await once(h)).toEqual({ changes: {}, unreadable: [root], noRepo: [root] })
  })
})
