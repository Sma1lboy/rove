import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

let home: string
let store: TaskIndexStore

beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), "rove-store-remove-"))
  store = new TaskIndexStore({ homeDir: home })
  await store.load()
})

afterEach(() => {
  rmSync(home, { recursive: true, force: true })
})

describe("TaskIndexStore.remove", () => {
  it("removes the task from cache AND disk", async () => {
    const task = await store.create({
      repo: "/repo",
      title: "t",
      branch: "rove/t",
      worktreePath: "/repo/wt",
      status: "backlog",
    })
    await store.remove(task.id)
    expect(store.list().some((t) => t.id === task.id)).toBe(false)

    const reloaded = new TaskIndexStore({ homeDir: home })
    await reloaded.load()
    expect(reloaded.list().some((t) => t.id === task.id)).toBe(false)
  })

  it("writes tasks.json compact — no pretty-print indentation", async () => {
    await store.create({
      repo: "/repo",
      title: "t",
      branch: "rove/t",
      worktreePath: "/repo/wt",
      status: "backlog",
    })
    const raw = readFileSync(store.filePath, "utf8")
    expect(raw).toBe(`${JSON.stringify(JSON.parse(raw))}\n`)
  })
})
