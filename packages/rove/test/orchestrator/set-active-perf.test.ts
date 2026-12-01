import type * as FsPromises from "node:fs/promises"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Orchestrator } from "@sma1lboy/rove-core/orchestrator/core.ts"
import { TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const renameCalls = vi.hoisted(() => ({ dests: [] as string[] }))
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof FsPromises>()
  return {
    ...actual,
    rename: async (from: string, to: string) => {
      renameCalls.dests.push(String(to))
      return actual.rename(from, to)
    },
  }
})

describe("setActiveTask focus-switch op budget", () => {
  let home: string
  let orch: Orchestrator
  let store: TaskIndexStore

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), "rove-set-active-perf-"))
    vi.stubEnv("ROVE_HOME_DIR", home)
    store = new TaskIndexStore({ homeDir: home })
    await store.load()
    orch = new Orchestrator({ store, worktrees: new GitWorktreeManager() })
    renameCalls.dests.length = 0
  })

  afterEach(async () => {
    vi.unstubAllEnvs()
    orch.dispose()
    await rm(home, { recursive: true, force: true })
  })

  function diskWritesToManifest(): number {
    return renameCalls.dests.filter((dest) => dest === store.filePath).length
  }

  it("does no disk rewrite, no snapshot broadcast and no updatedAt change across 10 focus switches", async () => {
    const ids: string[] = []
    for (let i = 0; i < 5; i++) {
      const t = await orch.createTask({ repo: "/repo", title: `t${i}`, branch: `t${i}`, vendor: "claude" })
      ids.push(String(t.id))
    }
    const stamps = () => orch.listTasks().map((task) => task.updatedAt)
    const before = stamps()
    let snapshotPublishes = 0
    const unsub = orch.subscribeTasks(() => {
      snapshotPublishes++
    })

    renameCalls.dests.length = 0
    snapshotPublishes = 0

    for (let i = 0; i < 10; i++) {
      await orch.setActiveTask(ids[i % 5] ?? null)
    }

    expect(diskWritesToManifest()).toBe(0)
    expect(snapshotPublishes).toBe(0)
    expect(stamps()).toEqual(before)

    unsub()
  })
})
