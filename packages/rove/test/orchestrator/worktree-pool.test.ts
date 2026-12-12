import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import type { CloneIgnoredDeps } from "@sma1lboy/rove-core/orchestrator/worktree/clone-ignored.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import { worktreeRootFor } from "@sma1lboy/rove-core/orchestrator/worktree/paths.ts"
import {
  POOL_DIR_NAME,
  POOL_TTL_MS,
  WORKTREE_POOL_SIZE_ENV,
  WORKTREE_POOL_SIZE_KEY,
  WorktreePool,
  listPoolEntries,
  sweepWorktreePool,
} from "@sma1lboy/rove-core/orchestrator/worktree/pool.ts"
import { patchStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { afterEach, beforeEach, describe, expect, test } from "vitest"

let tmpRoot: string
let repo: string
let prevHome: string | undefined
let prevSize: string | undefined

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false", ...args], {
    cwd,
    encoding: "utf8",
  })
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`)
  return r.stdout.trim()
}

const cloneDeps: CloneIgnoredDeps = {
  platform: "darwin",
  statDev: async () => 1,
  isApfs: async () => true,
  clone: (source, target) => fs.promises.cp(source, target, { recursive: true }),
  log: () => {},
}

function manager(): GitWorktreeManager {
  return new GitWorktreeManager(undefined, () => cloneDeps, new WorktreePool(cloneDeps))
}

async function createTask(mgr: GitWorktreeManager, slug: string, baseRef?: string): Promise<string> {
  const info = await mgr.createForTask({ repo, slug, branch: `feat/${slug}`, baseRef, pooled: true })
  await mgr.pool.idle()
  return info.path
}

async function readyPaths(): Promise<string[]> {
  return (await listPoolEntries()).filter((e) => e.ready).map((e) => e.path)
}

beforeEach(() => {
  prevHome = process.env.ROVE_HOME_DIR
  prevSize = process.env[WORKTREE_POOL_SIZE_ENV]
  Reflect.deleteProperty(process.env, WORKTREE_POOL_SIZE_ENV)
  tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "rove-pool-")))
  process.env.ROVE_HOME_DIR = path.join(tmpRoot, "home")
  repo = path.join(tmpRoot, "repo")
  fs.mkdirSync(repo, { recursive: true })
  git(repo, "init", "-q", "-b", "main")
  fs.writeFileSync(path.join(repo, ".gitignore"), "node_modules/\n")
  fs.writeFileSync(path.join(repo, "README.md"), "one")
  git(repo, "add", "-A")
  git(repo, "commit", "-q", "-m", "init")
  fs.mkdirSync(path.join(repo, "node_modules/dep"), { recursive: true })
  fs.writeFileSync(path.join(repo, "node_modules/dep/index.js"), "dep")
})

afterEach(() => {
  if (prevHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = prevHome
  if (prevSize !== undefined) process.env[WORKTREE_POOL_SIZE_ENV] = prevSize
  fs.rmSync(tmpRoot, { recursive: true, force: true })
})

describe("pre-warmed worktree pool", () => {
  test("a local base follows only fast-forwards on cold and warm checkouts", async () => {
    const mgr = manager()
    const remote = path.join(tmpRoot, "remote")
    git(repo, "clone", "-q", repo, remote)
    git(repo, "remote", "add", "origin", remote)
    git(repo, "fetch", "origin")
    const original = git(repo, "rev-parse", "main")
    git(remote, "commit", "--allow-empty", "-m", "advance")
    const cold = await createTask(mgr, "cold", "main")
    expect(git(cold, "rev-parse", "HEAD")).toBe(git(remote, "rev-parse", "HEAD"))

    git(remote, "branch", "release")
    git(repo, "fetch", "origin")
    git(repo, "branch", "--set-upstream-to=origin/release", "main")
    git(remote, "checkout", "release")
    git(remote, "commit", "--allow-empty", "-m", "release")
    const warm = await createTask(mgr, "warm", "main")
    expect(git(warm, "rev-parse", "HEAD")).toBe(git(remote, "rev-parse", "HEAD"))
    expect(git(repo, "rev-parse", "main")).toBe(original)

    git(repo, "commit", "--allow-empty", "-m", "local work")
    const diverged = await createTask(mgr, "diverged", "main")
    expect(git(diverged, "rev-parse", "HEAD")).toBe(git(repo, "rev-parse", "main"))
  })

  test("the first task warms the pool, the next takes a warm checkout on its branch at the current base", async () => {
    const mgr = manager()
    await createTask(mgr, "t1")
    const warm = await readyPaths()
    expect(warm).toHaveLength(2)
    expect(warm.every((p) => path.basename(path.dirname(p)) === POOL_DIR_NAME)).toBe(true)

    fs.writeFileSync(path.join(repo, "README.md"), "two")
    git(repo, "commit", "-q", "-am", "second")
    const wt = await createTask(mgr, "t2")

    expect(wt).toBe(path.join(worktreeRootFor(repo), "t2"))
    expect(git(wt, "rev-parse", "--abbrev-ref", "HEAD")).toBe("feat/t2")
    expect(git(wt, "rev-parse", "HEAD")).toBe(git(repo, "rev-parse", "HEAD"))
    expect(git(wt, "status", "--porcelain")).toBe("")
    expect(fs.readFileSync(path.join(wt, "node_modules/dep/index.js"), "utf8")).toBe("dep")
    expect(warm.filter((p) => fs.existsSync(p))).toHaveLength(1)
    expect(await readyPaths()).toHaveLength(2)
  })

  test("a dirty warm checkout is thrown away, never handed to a task", async () => {
    const mgr = manager()
    await createTask(mgr, "t1")
    const [oldest, newest] = await readyPaths()
    fs.writeFileSync(path.join(oldest as string, "stray.txt"), "work")

    const wt = await createTask(mgr, "t2")

    expect(fs.existsSync(path.join(wt, "stray.txt"))).toBe(false)
    expect(fs.existsSync(oldest as string)).toBe(false)
    expect(fs.existsSync(newest as string)).toBe(false)
  })

  test("concurrent tasks each get a distinct checkout and the overflow takes the normal path", async () => {
    const mgr = manager()
    await createTask(mgr, "t0")
    const warm = await readyPaths()

    const paths = await Promise.all(["a", "b", "c"].map((s) => createTask(mgr, s)))

    expect(new Set(paths).size).toBe(3)
    for (const [i, p] of paths.entries()) expect(git(p, "rev-parse", "--abbrev-ref", "HEAD")).toBe(`feat/${"abc"[i]}`)
    expect(warm.filter((p) => fs.existsSync(p))).toHaveLength(0)
  })

  test("a non-default base or an existing branch bypasses the pool", async () => {
    const mgr = manager()
    await createTask(mgr, "t1")
    git(repo, "branch", "other")
    git(repo, "branch", "feat/existing")
    const warm = await readyPaths()

    await createTask(mgr, "t2", "other")
    await mgr.createForTask({ repo, slug: "existing", branch: "feat/existing", pooled: true })

    expect(await readyPaths()).toEqual(warm)
  })

  test("the sweep removes checkouts past the TTL and keeps fresh ones", async () => {
    const mgr = manager()
    await createTask(mgr, "t1")
    const warm = await readyPaths()

    expect(await sweepWorktreePool(Date.now())).toHaveLength(0)
    const removed = await sweepWorktreePool(Date.now() + POOL_TTL_MS + 1)

    expect(removed.map((r) => r.path).sort()).toEqual([...warm].sort())
    expect(warm.some((p) => fs.existsSync(p))).toBe(false)
    expect(git(repo, "worktree", "list", "--porcelain")).not.toContain(POOL_DIR_NAME)
  })

  test("size 0 warms nothing and leaves no pool behind", async () => {
    patchStateFile({ [WORKTREE_POOL_SIZE_KEY]: 0 })
    const mgr = manager()
    await createTask(mgr, "t1")
    await createTask(mgr, "t2")

    expect(await listPoolEntries()).toHaveLength(0)
    expect(fs.existsSync(path.join(worktreeRootFor(repo), POOL_DIR_NAME))).toBe(false)
  })
})
