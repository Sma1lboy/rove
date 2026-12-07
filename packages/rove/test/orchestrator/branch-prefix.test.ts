import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { parseBranchPrefix } from "@sma1lboy/rove-core/orchestrator/branch-prefix.ts"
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
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "rove-branchprefix-"))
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

function commitPrefixFile(content: string): void {
  fs.mkdirSync(path.join(repo, ".rove"), { recursive: true })
  fs.writeFileSync(path.join(repo, ".rove", "branch-prefix"), content)
  git("add", ".rove/branch-prefix")
  git("commit", "--quiet", "-m", "branch prefix")
}

function git(...args: string[]): void {
  const r = spawnSync("git", ["-C", repo, ...args], { encoding: "utf8" })
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`)
}

describe(".rove/branch-prefix", () => {
  test("new sessions start on a prefixed branch that keeps its prefix when the title arrives", async () => {
    commitPrefixFile("# every branch here is namespaced\njc/\n")
    const task = await orch.createTask({ repo })
    await orch.ensureWorktree(task.id)
    expect(orch.getTask(task.id)?.branch).toBe("jc/new-task")

    await orch.setTitle(task.id, "Fix login flow")
    expect(orch.getTask(task.id)?.branch).toBe("jc/fix-login-flow")
  })

  test("the repo's type convention is read past the prefix", async () => {
    commitPrefixFile("jc/\n")
    git("branch", "jc/feat/one")
    git("branch", "jc/feat/two")
    const task = await orch.createTask({ repo, title: "Add billing page" })
    await orch.ensureWorktree(task.id)
    expect(orch.getTask(task.id)?.branch).toBe("jc/feat/add-billing-page")
  })

  test("an explicit branch is taken as given", async () => {
    commitPrefixFile("jc/\n")
    const task = await orch.createTask({ repo, branch: "hotfix-now" })
    await orch.ensureWorktree(task.id)
    expect(orch.getTask(task.id)?.branch).toBe("hotfix-now")
  })

  test("a prefix git would reject is ignored", () => {
    expect(parseBranchPrefix("jc/\n")).toBe("jc/")
    expect(parseBranchPrefix("team-a-")).toBe("team-a-")
    for (const bad of ["../x/", "jc//", "-jc/", "j c/", "jc/.hidden/", "x.lock/", "# only a comment"]) {
      expect(parseBranchPrefix(bad)).toBeUndefined()
    }
  })
})
