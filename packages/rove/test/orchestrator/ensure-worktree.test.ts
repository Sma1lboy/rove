import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { Orchestrator } from "@sma1lboy/rove-core/orchestrator/core.ts"
import { coerceTask } from "@sma1lboy/rove-core/orchestrator/index/store-codec-rows.ts"
import { TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { serializeTask } from "@sma1lboy/rove-daemon/daemon/tasks/serialize-task.ts"
import { afterEach, beforeEach, describe, expect, test } from "vitest"

const REPO_INIT = path.resolve(__dirname, "./fixtures/repo-init.sh")

class FlakyStore extends TaskIndexStore {
  failNextUpdate = false
  deleteAfterNextUpdate = false
  dirtyWorktreeBeforeFailing = false

  override async update(id: string, patch: Partial<Parameters<TaskIndexStore["update"]>[1]>) {
    if (this.failNextUpdate) {
      this.failNextUpdate = false
      const created = (patch as { worktreePath?: string }).worktreePath
      if (this.dirtyWorktreeBeforeFailing && created) {
        fs.writeFileSync(path.join(created, "scratch.txt"), "left behind by the engine\n")
      }
      throw new Error("simulated store write failure")
    }
    const result = await super.update(id, patch as never)
    if (this.deleteAfterNextUpdate) {
      this.deleteAfterNextUpdate = false
      await super.remove(id)
    }
    return result
  }
}

let tmpRoot: string
let repo: string
let prevHome: string | undefined
let store: FlakyStore
let orch: Orchestrator

beforeEach(async () => {
  prevHome = process.env.ROVE_HOME_DIR
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "rove-ensure-wt-"))
  const home = path.join(tmpRoot, "home")
  process.env.ROVE_HOME_DIR = home
  repo = path.join(tmpRoot, "repo")
  const r = spawnSync("bash", [REPO_INIT, repo], { encoding: "utf8" })
  if (r.status !== 0) throw new Error(`repo-init.sh failed: ${r.stderr}\n${r.stdout}`)
  store = new FlakyStore({ homeDir: home })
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

describe("ensureWorktree — happy path", () => {
  test("creates + records the worktree, idempotent on a second call", async () => {
    const task = await orch.createTask({ repo })
    const p = await orch.ensureWorktree(task.id)
    expect(p).toBeTruthy()
    expect(fs.existsSync(p)).toBe(true)
    expect(orch.getTask(task.id)?.worktreePath).toBe(p)

    expect(await orch.ensureWorktree(task.id)).toBe(p)
    expect((await new GitWorktreeManager().list(repo)).length).toBe(1)
  })

  test("concurrent calls dedupe to one worktree + the same path", async () => {
    const task = await orch.createTask({ repo })
    const [a, b] = await Promise.all([orch.ensureWorktree(task.id), orch.ensureWorktree(task.id)])
    expect(a).toBe(b)
    expect((await new GitWorktreeManager().list(repo)).length).toBe(1)
  })
})

test("a removed worktree is told apart from one never made, also after a restart", async () => {
  const task = await orch.createTask({ repo, branch: "feat" })
  expect(serializeTask(orch.getTask(task.id) as Task).worktreeRemoved).toBeUndefined()
  spawnSync("git", ["worktree", "remove", await orch.ensureWorktree(task.id)], { cwd: repo })
  await orch.clearWorktreePath(task.id)
  const stored = coerceTask(JSON.parse(JSON.stringify(orch.getTask(task.id)))) as Task
  expect(serializeTask(stored).worktreeRemoved).toBe(true)
  await orch.ensureWorktree(task.id)
  expect(orch.getTask(task.id)?.worktreeRemoved).toBeUndefined()
})

test("a worktree deleted from disk comes back at the same path with what was committed", async () => {
  const task = await orch.createTask({ repo, branch: "feat" })
  const made = await orch.ensureWorktree(task.id)
  fs.writeFileSync(path.join(made, "kept.txt"), "kept\n")
  spawnSync("git", ["add", "kept.txt"], { cwd: made })
  spawnSync("git", ["commit", "-q", "-m", "kept"], { cwd: made })
  fs.rmSync(made, { recursive: true })

  const both = await Promise.all([orch.ensureWorktree(task.id), orch.ensureWorktree(task.id)])
  expect(both).toEqual([made, made])
  expect(fs.readFileSync(path.join(made, "kept.txt"), "utf8")).toBe("kept\n")
  expect(orch.getTask(task.id)?.worktreePath).toBe(made)
})

test.each([
  ["a plain folder", () => {}],
  ["a repository of its own", (dir: string) => void spawnSync("git", ["init", "-q", dir])],
])("%s standing where the worktree was is reported and left alone", async (_what, prepare) => {
  const task = await orch.createTask({ repo, branch: "feat" })
  const made = await orch.ensureWorktree(task.id)
  fs.rmSync(made, { recursive: true })
  fs.mkdirSync(made)
  prepare(made)
  fs.writeFileSync(path.join(made, "mine.txt"), "mine\n")
  const before = fs.readdirSync(made)

  await expect(orch.ensureWorktree(task.id)).rejects.toThrow("WORKTREE_PATH_TAKEN")
  expect(fs.readdirSync(made)).toEqual(before)

  fs.renameSync(made, `${made}-moved`)
  expect(await orch.ensureWorktree(task.id)).toBe(made)
  expect(fs.existsSync(path.join(made, "mine.txt"))).toBe(false)
})

test("a path another session's worktree now stands at is left to it, and this one gets a new folder", async () => {
  const task = await orch.createTask({ repo, branch: "feat", worktreeName: "first" })
  const made = await orch.ensureWorktree(task.id)
  fs.rmSync(made, { recursive: true })
  spawnSync("git", ["worktree", "prune"], { cwd: repo })
  spawnSync("git", ["worktree", "add", "-q", "-b", "other", made], { cwd: repo })
  const other = await orch.createTask({ repo, branch: "other" })
  await store.update(other.id, { worktreePath: made })

  const mine = await orch.ensureWorktree(task.id)
  expect(mine).not.toBe(made)
  expect(await new GitWorktreeManager().currentBranch(mine)).toBe("feat")
  expect(await orch.ensureWorktree(other.id)).toBe(made)
  expect(await new GitWorktreeManager().currentBranch(made)).toBe("other")
})

describe("ensureWorktree — partial-failure cleanup (no orphans)", () => {
  test("a failed worktreePath write rolls back the just-created worktree + frees the slug", async () => {
    const task = await orch.createTask({ repo })
    store.failNextUpdate = true

    await expect(orch.ensureWorktree(task.id)).rejects.toThrow(/simulated store write failure/)

    expect(orch.getTask(task.id)?.worktreePath).toBe("")
    expect(await new GitWorktreeManager().list(repo)).toEqual([])
  })

  test("a DIRTY worktree still rolls back — the rollback removal is forced", async () => {
    const task = await orch.createTask({ repo })
    store.failNextUpdate = true
    store.dirtyWorktreeBeforeFailing = true

    await expect(orch.ensureWorktree(task.id)).rejects.toThrow(/simulated store write failure/)

    expect(await new GitWorktreeManager().list(repo)).toEqual([])
    expect(orch.getTask(task.id)?.worktreePath).toBe("")
  })

  test("retry after a failed write succeeds cleanly (operation is idempotent/retryable)", async () => {
    const task = await orch.createTask({ repo })
    store.failNextUpdate = true
    await expect(orch.ensureWorktree(task.id)).rejects.toThrow()

    const p = await orch.ensureWorktree(task.id)
    expect(fs.existsSync(p)).toBe(true)
    expect(orch.getTask(task.id)?.worktreePath).toBe(p)
    const list = await new GitWorktreeManager().list(repo)
    expect(list.length).toBe(1)
    expect(list[0]?.path).toBe(p)
  })
})

describe("ensureWorktree — concurrent delete after a successful write", () => {
  test("returns the created path instead of throwing TaskNotFound", async () => {
    const task = await orch.createTask({ repo })
    store.deleteAfterNextUpdate = true

    const p = await orch.ensureWorktree(task.id)
    expect(p).toBeTruthy()
    expect(fs.existsSync(p)).toBe(true)
    expect(orch.getTask(task.id)).toBeUndefined()
  })
})

describe("ensureWorktree — recorded baseRef (durable fork point)", () => {
  test("persists baseRef on the task and cuts from it even after a daemon restart", async () => {
    spawnSync("git", ["checkout", "-q", "-b", "side-base"], { cwd: repo })
    fs.writeFileSync(path.join(repo, "SIDE.md"), "side\n")
    spawnSync("git", ["add", "SIDE.md"], { cwd: repo })
    spawnSync("git", ["commit", "-q", "-m", "side base"], { cwd: repo })
    const sideSha = spawnSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).stdout.trim()
    spawnSync("git", ["checkout", "-q", "main"], { cwd: repo })

    const task = await orch.createTask({ repo, baseRef: "side-base" })
    expect(orch.getTask(task.id)?.baseRef).toBe("side-base")

    const restarted = new Orchestrator({ store, worktrees: new GitWorktreeManager() })
    const p = await restarted.ensureWorktree(task.id)
    const ancestry = spawnSync("git", ["merge-base", "--is-ancestor", sideSha, "HEAD"], { cwd: p })
    expect(ancestry.status).toBe(0)
    expect(fs.existsSync(path.join(p, "SIDE.md"))).toBe(true)
  })
})
