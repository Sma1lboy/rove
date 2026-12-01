import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type TaskCreateInput, TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

describe("TaskIndexStore multi-process consistency", () => {
  let home: string

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), "rove-store-concurrency-"))
    await mkdir(join(home, ".rove"), { recursive: true })
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await rm(home, { recursive: true, force: true })
  })

  function input(title: string): TaskCreateInput {
    return {
      title,
      repo: "/repo",
      branch: `rove/${title}`,
      worktreePath: `/repo/.rove/worktrees/${title}`,
      kind: "task",
      status: "backlog",
    }
  }

  async function readDisk(): Promise<{
    tasks: Array<{ id: string; title: string }>
    removed?: Array<{ id: string; at: string }>
  }> {
    const raw = await readFile(join(home, ".rove", "tasks.json"), "utf8")
    return JSON.parse(raw)
  }

  it("keeps both tasks when two processes create concurrently", async () => {
    const procA = new TaskIndexStore({ homeDir: home })
    const procB = new TaskIndexStore({ homeDir: home })
    await procA.load()
    await procB.load()

    const [taskA, taskB] = await Promise.all([procA.create(input("alpha")), procB.create(input("beta"))])

    const disk = await readDisk()
    const ids = disk.tasks.map((t) => t.id).sort()
    expect(ids).toEqual([taskA.id, taskB.id].sort())
    expect(disk.tasks.map((t) => t.title).sort()).toEqual(["alpha", "beta"])
  })

  it("does not resurrect a task a peer process deleted", async () => {
    const procA = new TaskIndexStore({ homeDir: home })
    await procA.load()
    const task = await procA.create(input("doomed"))

    const procB = new TaskIndexStore({ homeDir: home })
    await procB.load()
    expect(procB.get(task.id)).toBeDefined()

    await procA.remove(task.id)
    const survivor = await procB.create(input("survivor"))

    const disk = await readDisk()
    const ids = disk.tasks.map((t) => t.id)
    expect(ids).toContain(survivor.id)
    expect(ids).not.toContain(task.id)
  })

  it("a peer's deletion beats this instance's pending edit (persistent tombstone)", async () => {
    const procA = new TaskIndexStore({ homeDir: home })
    await procA.load()
    const task = await procA.create(input("doomed"))

    const procB = new TaskIndexStore({ homeDir: home })
    await procB.load()

    await procA.remove(task.id)
    await procB.update(task.id, { title: "edited" }).catch(() => undefined)
    const survivor = await procB.create(input("survivor"))

    const disk = await readDisk()
    const ids = disk.tasks.map((t) => t.id)
    expect(ids).toContain(survivor.id)
    expect(ids).not.toContain(task.id)
    expect(disk.removed?.some((r) => r.id === task.id)).toBe(true)
  })

  it("does not resurrect a legacy task after a peer creates the canonical index", async () => {
    const legacyDir = join(home, ".rove")
    await mkdir(legacyDir, { recursive: true })
    const first = {
      ...input("first"),
      id: "01J000000000000000000FIRST",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    }
    const second = {
      ...input("second"),
      id: "01J00000000000000000SECOND",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    }
    await writeFile(join(legacyDir, "tasks.json"), JSON.stringify({ version: 3, tasks: [first, second] }), "utf8")

    const procA = new TaskIndexStore({ homeDir: home })
    const procB = new TaskIndexStore({ homeDir: home })
    await procA.load()
    await procB.load()

    await procA.remove(first.id)
    await procB.update(second.id, { title: "updated by B" })

    const disk = await readDisk()
    expect(disk.tasks).toHaveLength(1)
    expect(disk.tasks[0]).toMatchObject({ id: second.id, title: "updated by B" })
  })

  it("does not resurrect a task this process deleted from a stale disk copy", async () => {
    await writeFile(
      join(home, ".rove", "tasks.json"),
      JSON.stringify({
        version: 3,
        tasks: [
          {
            ...input("gone"),
            id: "01J0000000000000000000GONE",
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
      }),
      "utf8",
    )
    const store = new TaskIndexStore({ homeDir: home })
    await store.load()
    await store.remove("01J0000000000000000000GONE")

    const disk = await readDisk()
    expect(disk.tasks).toHaveLength(0)
  })

  it("evicts a task a peer deleted from its own cache, and tells listeners", async () => {
    const procA = new TaskIndexStore({ homeDir: home })
    await procA.load()
    const doomed = await procA.create(input("doomed"))

    const procB = new TaskIndexStore({ homeDir: home })
    await procB.load()
    expect(procB.get(doomed.id)).toBeDefined()

    let sawRemoval = false
    procB.subscribe((snapshot) => {
      sawRemoval = !snapshot.some((t) => t.id === doomed.id)
    })
    sawRemoval = false

    await procA.remove(doomed.id)
    await procB.create(input("unrelated"))

    expect(procB.get(doomed.id)).toBeUndefined()
    expect(procB.list().map((t) => t.title)).toEqual(["unrelated"])
    expect(sawRemoval).toBe(true)
  })

  it("reports whether remove() had anything to remove", async () => {
    const procA = new TaskIndexStore({ homeDir: home })
    await procA.load()
    const procB = new TaskIndexStore({ homeDir: home })
    await procB.load()
    const task = await procA.create(input("unseen-by-b"))

    expect(await procB.remove(task.id)).toBe(false)
    expect(await procA.remove(task.id)).toBe(true)
  })

  it("blocks the write path on the index lock", async () => {
    const store = new TaskIndexStore({ homeDir: home })
    await store.load()

    const lockPath = join(home, ".rove", "tasks.json.lock")
    await writeFile(lockPath, String(process.pid), "utf8")

    const backoffs = vi.spyOn(globalThis, "setTimeout")
    let settled = false
    const createP = store.create(input("blocked")).then((task) => {
      settled = true
      return task
    })

    await vi.waitFor(() => expect(backoffs.mock.calls.length).toBeGreaterThanOrEqual(3))
    expect(settled).toBe(false)

    await rm(lockPath)
    const task = await createP
    expect(settled).toBe(true)
    expect(store.get(task.id)).toBeDefined()
    const disk = await readDisk()
    expect(disk.tasks.map((t) => t.id)).toContain(task.id)
  })
})
