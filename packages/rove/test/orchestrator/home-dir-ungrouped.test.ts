import { execFileSync } from "node:child_process"
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Orchestrator } from "@sma1lboy/rove-core/orchestrator/core.ts"
import { TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import type { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import { addSavedRepo, storedRepos } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { createRoveCore } from "../../src/core/index.ts"

let home: string
let other: string
let originalHome: string | undefined

beforeEach(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), "rove-home-rule-")))
  other = await realpath(await mkdtemp(join(tmpdir(), "rove-home-rule-other-")))
  originalHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = home
})

afterEach(async () => {
  // biome-ignore lint/performance/noDelete: assigning undefined would leave the string "undefined".
  if (originalHome === undefined) delete process.env.ROVE_HOME_DIR
  else process.env.ROVE_HOME_DIR = originalHome
  for (const dir of [home, other]) await rm(dir, { recursive: true, force: true })
})

async function openOrchestrator(): Promise<{ store: TaskIndexStore; orch: Orchestrator }> {
  const store = new TaskIndexStore({ homeDir: home })
  await store.load()
  return { store, orch: new Orchestrator({ store, worktrees: {} as unknown as GitWorktreeManager }) }
}

describe("home directory", () => {
  it("a session opened at home lands in Ungrouped", async () => {
    const { orch } = await openOrchestrator()
    const task = await orch.openDirectoryTask({ dir: home })
    expect(orch.getTask(task.id)).toMatchObject({ kind: "dir", repo: home, noProject: true })
    orch.dispose()
  })

  it("refuses moving a session to home", async () => {
    const { orch } = await openOrchestrator()
    addSavedRepo(other, { skipGate: true })
    const elsewhere = await orch.openDirectoryTask({ dir: other })
    await expect(orch.moveTaskToProject(elsewhere.id, home)).rejects.toThrow(/HOME_NOT_A_PROJECT/)
    expect(storedRepos()).not.toContain(home)
    orch.dispose()
  })

  it("a home session moved into a project stays there after a reload", async () => {
    const { orch } = await openOrchestrator()
    addSavedRepo(other, { skipGate: true })
    const atHome = await orch.openDirectoryTask({ dir: home })
    await orch.moveTaskToProject(atHome.id, other)
    orch.dispose()

    const again = new TaskIndexStore({ homeDir: home })
    await again.load()
    expect(again.get(atHome.id)).toMatchObject({ repo: other, worktreePath: home })
    expect(again.get(atHome.id)?.noProject).toBeUndefined()
  })

  it("a git repo at home is still not a project: never saved, no worktree sessions cut from it", async () => {
    execFileSync("git", ["init", "-q", home])
    expect(addSavedRepo(home).rejected).toBe("homeDirectory")
    const { orch } = await openOrchestrator()
    await expect(orch.createTask({ repo: home, title: "dotfiles" })).rejects.toThrow(/HOME_NOT_A_PROJECT/)
    orch.dispose()
  })

  it("boot moves a stored home session to Ungrouped and drops a saved home project, keeping the rest", async () => {
    await mkdir(join(home, ".rove"), { recursive: true })
    const row = {
      title: "mimo",
      branch: "",
      status: "in_progress",
      kind: "dir",
      vendor: "claude",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    }
    await writeFile(
      join(home, ".rove", "tasks.json"),
      JSON.stringify({
        version: 3,
        tasks: [
          { ...row, id: "01HOME", repo: home, worktreePath: home },
          { ...row, id: "01OTHER", title: "other", repo: other, worktreePath: other },
        ],
      }),
    )
    addSavedRepo(home, { skipGate: true })
    addSavedRepo(other, { skipGate: true })

    const core = await createRoveCore({ homeDir: home })
    expect(core.store.get("01HOME")).toMatchObject({ title: "mimo", vendor: "claude", noProject: true, repo: home })
    expect(core.store.get("01OTHER")?.noProject).toBeUndefined()
    expect(storedRepos()).toEqual([other])
    await core.close()

    const again = new TaskIndexStore({ homeDir: home })
    await again.load()
    expect(again.get("01HOME")?.noProject).toBe(true)
  })
})
