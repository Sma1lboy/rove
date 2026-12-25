import { execFileSync } from "node:child_process"
import { mkdtemp, realpath, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Orchestrator } from "@sma1lboy/rove-core/orchestrator/core.ts"
import { TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import type { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import { storedRepos } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

let home: string
let repo: string
let orch: Orchestrator

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "rove-bot-home-"))
  repo = await realpath(await mkdtemp(join(tmpdir(), "rove-bot-try-")))
  vi.stubEnv("ROVE_HOME_DIR", home)
  execFileSync("git", ["init", "-q", repo])
  const store = new TaskIndexStore({ homeDir: home })
  await store.load()
  orch = new Orchestrator({ store, worktrees: {} as GitWorktreeManager })
})

afterEach(async () => {
  orch.dispose()
  vi.unstubAllEnvs()
  for (const dir of [home, repo]) await rm(dir, { recursive: true, force: true })
})

it("a bot's session in a new repository adds no workspace until it is moved out of the bot", async () => {
  const bot = await orch.openDirectoryTask({ dir: join(home, "bot") })
  await orch.setConnector(bot.id, "bot")

  const child = await orch.createTask({ repo, parentTaskId: bot.id })
  expect(storedRepos()).toEqual([])

  await orch.setParent(child.id, null)
  expect(orch.getTask(child.id)?.parentTaskId).toBeUndefined()
  expect(storedRepos()).toEqual([repo])
})
