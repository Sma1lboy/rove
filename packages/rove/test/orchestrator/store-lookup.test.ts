import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

describe("TaskIndexStore finds a session by id", () => {
  let home: string
  let store: TaskIndexStore

  const row = (id: string) => ({
    id,
    title: id,
    repo: "/repo",
    branch: id,
    worktreePath: `/repo/${id}`,
    kind: "task",
    status: "backlog",
    vendor: "claude",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  })
  const ids = () => store.list().map((t) => String(t.id))
  const lockPath = () => join(home, ".rove", "tasks.json.lock")
  const openWith = async (count: number) => {
    const tasks = Array.from({ length: count }, (_, i) => row(`t${i}`))
    await writeFile(join(home, ".rove", "tasks.json"), JSON.stringify({ version: 3, tasks }))
    store = new TaskIndexStore({ homeDir: home })
    await store.load()
  }

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), "rove-store-lookup-"))
    await mkdir(join(home, ".rove"), { recursive: true })
  })

  afterEach(async () => {
    await rm(home, { recursive: true, force: true })
  })

  it("without walking every session on each lookup", async () => {
    await openWith(1000)
    let reads = 0
    for (const task of store.list()) {
      const { id } = task
      const get = () => {
        reads++
        return id
      }
      Object.defineProperty(task, "id", { enumerable: true, get })
    }
    for (let i = 0; i < 1000; i++) store.get(`t${i}`)
    for (let i = 0; i < 1000; i++) store.get(`gone${i}`)
    expect(reads).toBeLessThanOrEqual(4000)
  })

  it("and the answer matches the list after every kind of change, also one whose save failed", async () => {
    await openWith(6)
    const other = new TaskIndexStore({ homeDir: home })
    await other.load()
    const known = new Set(ids())
    const matches = () => {
      for (const id of ids()) known.add(id)
      for (const id of known) expect(store.get(id)).toBe(store.list().find((t) => t.id === id))
    }
    const changes: Array<() => Promise<unknown>> = [
      () => store.create({ ...row("new"), id: undefined, title: "new" } as unknown as Task),
      () => store.update("t1", { title: "renamed", archived: true }),
      () => store.move("t2", 1),
      () => store.moveToFront("t4", ids()),
      () => store.moveBlock(["t0", "t1"], "t5", "after"),
      () => store.remove("t3"),
    ]
    matches()
    for (const change of changes) {
      const [before, order] = [store.list(), ids()]
      await mkdir(lockPath())
      const failed = change()
      matches()
      await expect(failed).rejects.toThrow()
      matches()
      expect([ids(), store.list()]).toEqual([order, before])
      await rm(lockPath(), { recursive: true })
      await change()
      matches()
    }
    expect(store.get("t1")).toMatchObject({ title: "renamed", archived: true })
    expect(store.get("t3")).toBeUndefined()

    await other.remove("t5")
    const added = await other.create({ ...row("elsewhere"), id: undefined } as unknown as Task)
    await store.update("t2", { title: "again" })
    matches()
    expect(store.get("t5")).toBeUndefined()
    expect(store.get(added.id)).toMatchObject({ title: "elsewhere" })
  }, 60_000)
})
