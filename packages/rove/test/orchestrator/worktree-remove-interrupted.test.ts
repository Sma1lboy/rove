import { execFileSync } from "node:child_process"
import {
  appendFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Orchestrator } from "@sma1lboy/rove-core/orchestrator/core.ts"
import { TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import { checkingPath, deletedPath } from "@sma1lboy/rove-core/orchestrator/worktree/remove/set-aside.ts"
import { TaskDeletionRunner } from "@sma1lboy/rove-daemon/daemon/tasks/task-deletion-runner.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const MB = 1024 * 1024

let root: string
let repo: string
let wt: string
let manager: GitWorktreeManager

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
const branches = () => git(repo, "branch", "--format=%(refname:short)").trim().split("\n")
const registered = () => git(repo, "worktree", "list", "--porcelain").includes(`worktree ${wt}\n`)
const remove = (opts = {}) => manager.remove(wt, { repo, branch: "topic", ...opts })

function put(path: string, data: string | Buffer): void {
  mkdirSync(join(wt, path, ".."), { recursive: true })
  writeFileSync(join(wt, path), data)
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "rove-wt-interrupted-")))
  vi.stubEnv("ROVE_HOME_DIR", join(root, "home"))
  for (const who of ["AUTHOR", "COMMITTER"]) {
    vi.stubEnv(`GIT_${who}_NAME`, "t")
    vi.stubEnv(`GIT_${who}_EMAIL`, "t@t")
  }
  repo = join(root, "repo")
  wt = join(root, "wt")
  mkdirSync(repo)
  git(repo, "init", "-q", "-b", "main")
  writeFileSync(join(repo, "note.txt"), "committed\n")
  writeFileSync(join(repo, ".gitignore"), ".scratch/\ncache-*/\n")
  git(repo, "add", "-A")
  git(repo, "commit", "-qm", "start")
  git(repo, "worktree", "add", "-q", wt, "-b", "topic")
  manager = new GitWorktreeManager()
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

it("a removal cut off while deleting files is finished by the next one, branch and all", async () => {
  renameSync(wt, deletedPath(wt))
  rmSync(join(deletedPath(wt), "note.txt"))

  await remove({ deleteBranch: true })

  expect(readdirSync(root).sort()).toEqual(["repo"])
  expect(branches()).toEqual(["main"])
})

it("a removal cut off before its last check is checked again, so work written meanwhile is refused and put back", async () => {
  git(repo, "worktree", "move", wt, checkingPath(wt))
  appendFileSync(join(checkingPath(wt), "note.txt"), "not committed\n")

  await expect(remove()).rejects.toThrow(/note\.txt/)
  expect(readFileSync(join(wt, "note.txt"), "utf8")).toBe("committed\nnot committed\n")
  expect(registered()).toBe(true)

  git(wt, "checkout", "-q", "--", ".")
  git(repo, "worktree", "move", wt, checkingPath(wt))
  await remove()
  expect(readdirSync(root).sort()).toEqual(["repo"])
})

it("a file written after the first check is still refused, and nothing is deleted", async () => {
  put(".rove/teardown.sh", "echo late > late.txt\n")
  git(wt, "add", "-A")
  git(wt, "commit", "-qm", "teardown")

  await expect(remove()).rejects.toThrow(/late\.txt/)
  expect(readFileSync(join(wt, "late.txt"), "utf8")).toBe("late\n")
  expect(registered()).toBe(true)
})

it("a worktree git keeps locked is not removed, forced or not", async () => {
  git(repo, "worktree", "lock", wt)
  await expect(remove()).rejects.toThrow()
  await expect(remove({ force: true })).rejects.toThrow()
  expect(existsSync(join(wt, "note.txt"))).toBe(true)
})

it("the main checkout is never removed, forced or not", async () => {
  for (const force of [true, false]) {
    await expect(manager.remove(repo, { repo, force })).rejects.toThrow(/main working tree/)
    expect(readFileSync(join(repo, "note.txt"), "utf8")).toBe("committed\n")
    expect(existsSync(join(repo, ".git", "HEAD"))).toBe(true)
    expect(readdirSync(root).sort()).toEqual(["repo", "wt"])
  }
})

it("a worktree of a bare repository is removed, and the bare repository itself is not", async () => {
  const bare = join(root, "bare.git")
  const linked = join(root, "linked")
  git(root, "clone", "-q", "--bare", repo, bare)
  git(bare, "worktree", "add", "-q", linked, "topic")

  await manager.remove(linked, { repo: bare, force: true })
  await expect(manager.remove(bare, { repo: bare, force: true })).rejects.toThrow()

  expect(readdirSync(root).sort()).toEqual(["bare.git", "repo", "wt"])
  expect(git(bare, "worktree", "list", "--porcelain")).not.toContain(linked)
  expect(existsSync(join(bare, "HEAD"))).toBe(true)
})

it("only the removed worktree goes: its neighbours and their leftovers stay", async () => {
  const other = join(root, "wt-2")
  git(repo, "worktree", "add", "-q", other, "-b", "other")
  mkdirSync(deletedPath(other))
  await remove({ force: true })
  expect(readdirSync(root).sort()).toEqual([".rove-deleted-wt-2", "repo", "wt-2"])
})

it("small ignored folders are refused however large they are together, and a large one is let go", async () => {
  for (const name of ["a", "b", "c"]) put(`cache-${name}/blob`, Buffer.alloc(30 * MB, 1))
  put(".scratch/big", Buffer.alloc(70 * MB, 1))
  const { ignored } = await manager.pendingWork(wt)
  expect([...ignored].sort()).toEqual(["cache-a/", "cache-b/", "cache-c/"])
  await expect(remove()).rejects.toThrow(/cache-a/)

  for (const name of ["a", "b", "c"]) rmSync(join(wt, `cache-${name}`), { recursive: true })
  await remove()
  expect(existsSync(wt)).toBe(false)
}, 30_000)

it("a file counted once on disk is not taken for a large folder because it has many names", async () => {
  put(".scratch/plan", Buffer.alloc(MB, 1))
  for (let n = 0; n < 80; n++) linkSync(join(wt, ".scratch/plan"), join(wt, `.scratch/plan-${n}`))
  expect((await manager.pendingWork(wt)).ignored).toEqual([".scratch/"])
})

it("after a restart the daemon finishes a cut-off deletion, but not over work it never checked", async () => {
  const store = new TaskIndexStore({ homeDir: join(root, "home") })
  await store.load()
  const task = await store.create({
    repo,
    title: "large",
    branch: "topic",
    worktreePath: wt,
    status: "backlog",
    kind: "task",
    vendor: "claude",
  })
  const deletion = { phase: "running", force: false, requestedAt: new Date().toISOString() } as const
  const orch = new Orchestrator({ store, worktrees: manager })
  const restart = async () => {
    await store.update(task.id, { deletion })
    const runner = new TaskDeletionRunner(orch, { tearDownTaskSession: async () => {} }, () => {})
    runner.resume(orch.listTasks())
    await runner.drain()
  }
  try {
    git(repo, "worktree", "move", wt, checkingPath(wt))
    writeFileSync(join(checkingPath(wt), "new.txt"), "not committed\n")
    await restart()
    expect(orch.getTask(task.id)?.deletion).toMatchObject({ phase: "error" })
    expect(readFileSync(join(wt, "new.txt"), "utf8")).toBe("not committed\n")

    rmSync(join(wt, "new.txt"))
    renameSync(wt, deletedPath(wt))
    rmSync(join(deletedPath(wt), "note.txt"))
    await restart()
    expect(orch.getTask(task.id)).toBeUndefined()
    expect(existsSync(deletedPath(wt))).toBe(false)
  } finally {
    orch.dispose()
  }
})
