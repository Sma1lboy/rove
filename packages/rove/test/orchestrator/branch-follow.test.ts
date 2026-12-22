import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { Orchestrator } from "@sma1lboy/rove-core/orchestrator/core.ts"
import { TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import { afterEach, beforeEach, describe, expect, test } from "vitest"

const REPO_INIT = path.resolve(__dirname, "./fixtures/repo-init.sh")

let tmpRoot: string
let repo: string
let orch: Orchestrator
let prevHome: string | undefined

beforeEach(async () => {
  prevHome = process.env.ROVE_HOME_DIR
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "rove-branchfollow-"))
  process.env.ROVE_HOME_DIR = path.join(tmpRoot, "home")
  repo = path.join(tmpRoot, "repo")
  const r = spawnSync("bash", [REPO_INIT, repo], { encoding: "utf8" })
  if (r.status !== 0) throw new Error(`repo-init.sh failed: ${r.stderr}\n${r.stdout}`)
  const store = new TaskIndexStore({ homeDir: process.env.ROVE_HOME_DIR })
  await store.load()
  orch = new Orchestrator({ store, worktrees: new GitWorktreeManager() })
})

afterEach(() => {
  if (prevHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = prevHome
  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  } catch {}
})

function gitOk(...args: string[]): void {
  const r = spawnSync("git", args, { encoding: "utf8" })
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`)
}

function gitBranches(): string[] {
  const r = spawnSync("git", ["branch", "--format=%(refname:short)"], { cwd: repo, encoding: "utf8" })
  return r.stdout
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean)
}

describe("branch follows title", () => {
  test("a branch rename reports each phase it finished, for the slow-request log", async () => {
    const task = await orch.createTask({ repo })
    await orch.ensureWorktree(task.id)
    const phases: string[] = []
    await orch.setBranch(task.id, "renamed", (name) => phases.push(name))
    expect(phases).toEqual(["git-find-repo", "git-branch-m", "store"])
  })

  test("renames the placeholder-derived branch when the title is set", async () => {
    const task = await orch.createTask({ repo })
    await orch.ensureWorktree(task.id)

    const placeholderBranch = "new-task"
    expect(orch.getTask(task.id)?.branch).toBe(placeholderBranch)
    expect(gitBranches()).toContain(placeholderBranch)

    await orch.setTitle(task.id, "Fix login flow")

    const expected = "fix-login-flow"
    expect(orch.getTask(task.id)?.branch).toBe(expected)
    expect(gitBranches()).toContain(expected)
    expect(gitBranches()).not.toContain(placeholderBranch)
  })

  test("renames a pre-Rove placeholder branch when its first title is set", async () => {
    const task = await orch.createTask({ repo })
    await orch.ensureWorktree(task.id)
    const legacyPlaceholder = `rove/new-task-${task.id.slice(-6).toLowerCase()}`
    await orch.setBranch(task.id, legacyPlaceholder)

    await orch.setTitle(task.id, "Fix migrated task")

    const expected = "fix-migrated-task"
    expect(orch.getTask(task.id)?.branch).toBe(expected)
    expect(gitBranches()).toContain(expected)
    expect(gitBranches()).not.toContain(legacyPlaceholder)
  })

  test("only follows once — a second rename leaves the branch alone", async () => {
    const task = await orch.createTask({ repo })
    await orch.ensureWorktree(task.id)

    await orch.setTitle(task.id, "First name")
    const afterFirst = "first-name"
    expect(orch.getTask(task.id)?.branch).toBe(afterFirst)

    await orch.setTitle(task.id, "Second name")
    expect(orch.getTask(task.id)?.branch).toBe(afterFirst)
    expect(gitBranches()).toContain(afterFirst)
  })

  test("does not rename a placeholder branch that has an upstream", async () => {
    const task = await orch.createTask({ repo })
    await orch.ensureWorktree(task.id)
    const placeholderBranch = "new-task"

    const remote = path.join(tmpRoot, "remote.git")
    gitOk("init", "--quiet", "--bare", remote)
    gitOk("-C", repo, "remote", "add", "origin", remote)
    gitOk("-C", repo, "push", "--quiet", "-u", "origin", placeholderBranch)

    await orch.setTitle(task.id, "Pushed already")

    expect(orch.getTask(task.id)?.title).toBe("Pushed already")
    expect(orch.getTask(task.id)?.branch).toBe(placeholderBranch)
    expect(gitBranches()).toContain(placeholderBranch)
  })

  test("resolves a collision with an existing branch to a -2 suffix", async () => {
    const task = await orch.createTask({ repo })
    await orch.ensureWorktree(task.id)
    const wanted = "fix-login-flow"

    gitOk("-C", repo, "branch", wanted)

    await orch.setTitle(task.id, "Fix login flow")

    expect(orch.getTask(task.id)?.branch).toBe(`${wanted}-2`)
    expect(gitBranches()).toContain(`${wanted}-2`)
    expect(gitBranches()).toContain(wanted)
  })

  test("keeps the old name when the upstream probe fails (ambiguity)", async () => {
    const task = await orch.createTask({ repo })
    await orch.ensureWorktree(task.id)
    const placeholderBranch = "new-task"

    const worktrees = (orch as unknown as { worktrees: { branchHasUpstream: () => Promise<boolean> } }).worktrees
    worktrees.branchHasUpstream = () => Promise.reject(new Error("probe boom"))

    await orch.setTitle(task.id, "Probe failed")

    expect(orch.getTask(task.id)?.title).toBe("Probe failed")
    expect(orch.getTask(task.id)?.branch).toBe(placeholderBranch)
    expect(gitBranches()).toContain(placeholderBranch)
  })

  test("a not-yet-materialised task derives its branch from the new title on ensureWorktree", async () => {
    const task = await orch.createTask({ repo })
    await orch.setTitle(task.id, "Pre-materialise name")
    expect(orch.getTask(task.id)?.branch).toBe("")

    await orch.ensureWorktree(task.id)
    expect(orch.getTask(task.id)?.branch).toBe("pre-materialise-name")
  })
})
