import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const gate = vi.hoisted(() => ({
  trap: null as ((from: string) => void) | null,
  block: null as Promise<void> | null,
}))

vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs/promises")>()
  return {
    ...real,
    rename: async (from: string, to: string): Promise<void> => {
      if (gate.trap && String(from).endsWith(".tmp")) {
        const trip = gate.trap
        const block = gate.block
        gate.trap = null
        trip(String(from))
        if (block) await block
      }
      return real.rename(from, to)
    },
  }
})

import { mkdir, mkdtemp, readFile, rm, unlink } from "node:fs/promises"
import { tmpdir } from "node:os"
import { type TaskCreateInput, TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"

describe("TaskIndexStore staging-file isolation", () => {
  let home: string

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), "rove-store-tmp-collision-"))
    await mkdir(join(home, ".rove"), { recursive: true })
  })

  afterEach(async () => {
    gate.trap = null
    gate.block = null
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

  it("a rival writer inside the critical section cannot break this save's rename", async () => {
    const storeA = new TaskIndexStore({ homeDir: home })
    const storeB = new TaskIndexStore({ homeDir: home })
    await storeA.load()
    await storeB.load()

    let releaseA!: () => void
    gate.block = new Promise<void>((resolve) => {
      releaseA = resolve
    })
    const paused = new Promise<string>((resolve) => {
      gate.trap = resolve
    })

    const saveA = storeA.create(input("alpha"))
    await paused

    await unlink(join(home, ".rove", "tasks.json.lock"))
    await storeB.create(input("beta"))

    releaseA()
    await expect(saveA).resolves.toBeDefined()
    const disk = JSON.parse(await readFile(join(home, ".rove", "tasks.json"), "utf8")) as {
      tasks: Array<{ title: string }>
    }
    expect(disk.tasks.some((t) => t.title === "alpha")).toBe(true)
  })
})
