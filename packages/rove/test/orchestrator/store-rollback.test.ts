import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type TaskCreateInput, TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

describe("TaskIndexStore rollback on a failed save", () => {
  let home: string

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), "rove-store-rollback-"))
    await mkdir(join(home, ".rove"), { recursive: true })
  })

  afterEach(async () => {
    await rm(home, { recursive: true, force: true })
  })

  const lockPath = (): string => join(home, ".rove", "tasks.json.lock")

  const breakSaves = async (): Promise<void> => {
    await mkdir(lockPath(), { recursive: true })
  }
  const healSaves = (): Promise<void> => rm(lockPath(), { recursive: true, force: true })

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

  async function diskTitles(): Promise<string[]> {
    const raw = await readFile(join(home, ".rove", "tasks.json"), "utf8")
    return (JSON.parse(raw) as { tasks: Array<{ title: string }> }).tasks.map((t) => t.title)
  }

  it("drops a create whose save failed, and no later save resurrects it", async () => {
    const store = new TaskIndexStore({ homeDir: home })
    await store.load()

    await breakSaves()
    await expect(store.create(input("ghost"))).rejects.toThrow()
    expect(store.list()).toHaveLength(0)

    await healSaves()
    await store.create(input("unrelated"))
    expect(await diskTitles()).toEqual(["unrelated"])
  })

  it("restores the previous value of an update whose save failed", async () => {
    const store = new TaskIndexStore({ homeDir: home })
    await store.load()
    const task = await store.create(input("orig"))

    await breakSaves()
    await expect(store.update(task.id, { title: "renamed" })).rejects.toThrow()
    expect(store.get(task.id)?.title).toBe("orig")
    expect(store.get(task.id)?.updatedAt).toBe(task.updatedAt)

    await healSaves()
    await store.create(input("unrelated"))
    expect((await diskTitles()).sort()).toEqual(["orig", "unrelated"])
  })

  it("restores the previous order of a move whose save failed", async () => {
    const store = new TaskIndexStore({ homeDir: home })
    await store.load()
    const a = await store.create(input("a"))
    await store.create(input("b"))

    await breakSaves()
    await expect(store.move(a.id, 1)).rejects.toThrow()
    expect(store.list().map((t) => t.title)).toEqual(["a", "b"])
    expect(store.list()[0]?.updatedAt).toBe(a.updatedAt)

    await healSaves()
    await store.create(input("c"))
    expect(await diskTitles()).toEqual(["a", "b", "c"])
  })

  it("restores the previous order of a move-to-front whose save failed", async () => {
    const store = new TaskIndexStore({ homeDir: home })
    await store.load()
    const a = await store.create(input("a"))
    const b = await store.create(input("b"))
    const c = await store.create(input("c"))

    await breakSaves()
    await expect(store.moveToFront(c.id, [a.id, b.id, c.id])).rejects.toThrow()
    expect(store.list().map((t) => t.title)).toEqual(["a", "b", "c"])
    expect(store.list()[2]?.updatedAt).toBe(c.updatedAt)

    await healSaves()
    await store.create(input("d"))
    expect(await diskTitles()).toEqual(["a", "b", "c", "d"])
  })

  it("keeps a task whose delete failed, and no later save completes the deletion", async () => {
    const store = new TaskIndexStore({ homeDir: home })
    await store.load()
    const task = await store.create(input("doomed"))

    await breakSaves()
    await expect(store.remove(task.id)).rejects.toThrow()
    expect(store.list().map((t) => t.title)).toEqual(["doomed"])

    await healSaves()
    await store.create(input("unrelated"))
    expect((await diskTitles()).sort()).toEqual(["doomed", "unrelated"])
  })

  it("never lets two failed updates on one id reach disk, whichever rolls back first", async () => {
    const store = new TaskIndexStore({ homeDir: home })
    await store.load()
    const task = await store.create(input("orig"))

    await breakSaves()
    const first = store.update(task.id, { title: "first" })
    const second = store.update(task.id, { title: "second" })
    await expect(first).rejects.toThrow()
    await expect(second).rejects.toThrow()

    await healSaves()
    await store.create(input("unrelated"))
    expect((await diskTitles()).sort()).toEqual(["orig", "unrelated"])
  })
})
