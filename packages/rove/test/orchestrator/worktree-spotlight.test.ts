import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { SPOTLIGHT_BASELINE_REF, SpotlightManager } from "@sma1lboy/rove-core/orchestrator/worktree/spotlight.ts"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

vi.setConfig({ testTimeout: 30_000 })

let tmpRoot: string
let repo: string
let wtA: string
let wtB: string
let managers: SpotlightManager[]

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" })
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`)
  return r.stdout
}

function writeRel(root: string, rel: string, content: string): void {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
  fs.writeFileSync(path.join(root, rel), content)
}

const readRel = (root: string, rel: string): string => fs.readFileSync(path.join(root, rel), "utf8")
const existsRel = (root: string, rel: string): boolean => fs.existsSync(path.join(root, rel))

const SYNC_WAIT = { timeout: 10_000 }

function makeManager(debounceMs = 60): SpotlightManager {
  const m = new SpotlightManager({ debounceMs })
  managers.push(m)
  return m
}

beforeEach(() => {
  managers = []
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "rove-spotlight-"))
  repo = path.join(tmpRoot, "repo")
  fs.mkdirSync(repo)
  git(repo, "init", "-q", ".")
  git(repo, "config", "user.email", "test@example.com")
  git(repo, "config", "user.name", "Test")
  writeRel(repo, "keep.txt", "keep0\n")
  writeRel(repo, "a.txt", "a0\n")
  writeRel(repo, "b.txt", "b0\n")
  writeRel(repo, ".gitignore", "node_modules/\n*.log\n")
  git(repo, "add", "-A")
  git(repo, "commit", "-qm", "init")
  writeRel(repo, "node_modules/dep/index.js", "main-ignored\n")
  wtA = path.join(tmpRoot, "wt-a")
  wtB = path.join(tmpRoot, "wt-b")
  git(repo, "worktree", "add", "-q", wtA, "-b", "feat/a")
  git(repo, "worktree", "add", "-q", wtB, "-b", "feat/b")
})

afterEach(async () => {
  await Promise.allSettled(managers.map((m) => m.closeAll()))
  fs.rmSync(tmpRoot, { recursive: true, force: true })
})

describe("SpotlightManager", () => {
  test("enables, syncs added/edited/deleted files via debounced watch without touching ignored files or HEAD, and restores losslessly", async () => {
    writeRel(wtA, "a.txt", "a-from-wt\n")
    fs.rmSync(path.join(wtA, "b.txt"))
    writeRel(wtA, "added/init.txt", "init-new\n")
    writeRel(wtA, "debug.log", "ignored-log\n")

    const mainHeadBefore = git(repo, "rev-parse", "HEAD").trim()
    const mainBranchBefore = git(repo, "rev-parse", "--abbrev-ref", "HEAD").trim()
    const wtHeadBefore = git(wtA, "rev-parse", "HEAD").trim()
    const keepMtimeBefore = fs.statSync(path.join(repo, "keep.txt"), { bigint: true }).mtimeNs

    const mgr = makeManager(50)
    const enabled = await mgr.enable({
      taskId: "task-a",
      workspaceTaskId: "task-a",
      repo,
      worktreePath: wtA,
      branch: "feat/a",
    })

    expect(enabled.active).toBe(true)
    expect(enabled.alreadyActive).toBe(false)
    expect(enabled.spotlight.baselineRef).toBe(SPOTLIGHT_BASELINE_REF)
    expect(readRel(repo, "a.txt")).toBe("a-from-wt\n")
    expect(existsRel(repo, "b.txt")).toBe(false)
    expect(readRel(repo, "added/init.txt")).toBe("init-new\n")
    expect(existsRel(repo, "debug.log")).toBe(false)
    expect(readRel(repo, "node_modules/dep/index.js")).toBe("main-ignored\n")
    expect(fs.statSync(path.join(repo, "keep.txt"), { bigint: true }).mtimeNs).toBe(keepMtimeBefore)
    expect(git(repo, "rev-parse", "HEAD").trim()).toBe(mainHeadBefore)
    expect(git(repo, "rev-parse", "--abbrev-ref", "HEAD").trim()).toBe(mainBranchBefore)
    expect(git(wtA, "rev-parse", "HEAD").trim()).toBe(wtHeadBefore)
    expect(git(repo, "rev-parse", "--verify", SPOTLIGHT_BASELINE_REF).trim()).toHaveLength(40)

    writeRel(wtA, "live/created.txt", "live-1\n")
    writeRel(wtA, "a.txt", "a-live-2\n")
    fs.rmSync(path.join(wtA, "added/init.txt"))

    await vi.waitFor(() => {
      expect(existsRel(repo, "live/created.txt")).toBe(true)
      expect(readRel(repo, "live/created.txt")).toBe("live-1\n")
      expect(readRel(repo, "a.txt")).toBe("a-live-2\n")
      expect(existsRel(repo, "added/init.txt")).toBe(false)
    }, SYNC_WAIT)
    expect(fs.statSync(path.join(repo, "keep.txt"), { bigint: true }).mtimeNs).toBe(keepMtimeBefore)

    const countBeforeIgnored = mgr.status({ repo }).spotlight?.syncCount ?? 0
    writeRel(wtA, "node_modules/other/x.js", "wt-ignored\n")
    writeRel(wtA, "temp.log", "ignored\n")
    writeRel(wtA, "live/after-ignored.txt", "synced\n")
    await vi.waitFor(() => {
      expect(existsRel(repo, "live/after-ignored.txt")).toBe(true)
      expect(mgr.status({ repo }).spotlight?.syncCount ?? 0).toBeGreaterThan(countBeforeIgnored)
    }, SYNC_WAIT)
    expect(existsRel(repo, "node_modules/other/x.js")).toBe(false)
    expect(existsRel(repo, "temp.log")).toBe(false)

    const disabled = await mgr.disable({ repo })
    expect(disabled.active).toBe(false)
    expect(disabled.stopped).toBe(true)
    expect(disabled.restored).toBe(true)
    expect(mgr.hasActive()).toBe(false)
    expect(readRel(repo, "a.txt")).toBe("a0\n")
    expect(readRel(repo, "b.txt")).toBe("b0\n")
    expect(existsRel(repo, "live/created.txt")).toBe(false)
    expect(existsRel(repo, "live/after-ignored.txt")).toBe(false)
    expect(readRel(repo, "node_modules/dep/index.js")).toBe("main-ignored\n")
    expect(git(repo, "status", "--porcelain")).toBe("")
    expect(spawnSync("git", ["rev-parse", "--verify", "-q", SPOTLIGHT_BASELINE_REF], { cwd: repo }).status).not.toBe(0)
  }, 30_000)

  test("refuses dirty main repo for tracked edits and untracked files without modifying it", async () => {
    const mgr = makeManager(50)
    writeRel(repo, "a.txt", "local-dirty\n")
    await expect(
      mgr.enable({ taskId: "task-a", workspaceTaskId: "task-a", repo, worktreePath: wtA, branch: "feat/a" }),
    ).rejects.toThrow(/^SPOTLIGHT_DIRTY_BASE:/)
    expect(readRel(repo, "a.txt")).toBe("local-dirty\n")
    expect(mgr.hasActive()).toBe(false)

    git(repo, "checkout", "--", "a.txt")
    writeRel(repo, "untracked.txt", "keep-me\n")
    await expect(
      mgr.enable({ taskId: "task-a", workspaceTaskId: "task-a", repo, worktreePath: wtA, branch: "feat/a" }),
    ).rejects.toThrow(/^SPOTLIGHT_DIRTY_BASE:/)
    expect(readRel(repo, "untracked.txt")).toBe("keep-me\n")
    expect(spawnSync("git", ["rev-parse", "--verify", "-q", SPOTLIGHT_BASELINE_REF], { cwd: repo }).status).not.toBe(0)
  })

  test("refuses main repo mid-merge with SPOTLIGHT_REFUSED", async () => {
    const mgr = makeManager(50)
    fs.writeFileSync(path.join(repo, ".git", "MERGE_HEAD"), `${git(repo, "rev-parse", "HEAD").trim()}\n`)
    await expect(
      mgr.enable({ taskId: "task-a", workspaceTaskId: "task-a", repo, worktreePath: wtA, branch: "feat/a" }),
    ).rejects.toThrow(/^SPOTLIGHT_REFUSED:.*MERGE_HEAD/)
  })

  test("refuses a second task on the same main repo with SPOTLIGHT_ACTIVE, and syncs idempotently for the same task", async () => {
    writeRel(wtA, "a.txt", "from-a-1\n")
    writeRel(wtB, "a.txt", "from-b\n")
    const mgr = makeManager(500)

    await mgr.enable({ taskId: "task-a", workspaceTaskId: "task-a", repo, worktreePath: wtA, branch: "feat/a" })
    await expect(
      mgr.enable({ taskId: "task-b", workspaceTaskId: "task-b", repo, worktreePath: wtB, branch: "feat/b" }),
    ).rejects.toThrow(/^SPOTLIGHT_ACTIVE:/)
    expect(readRel(repo, "a.txt")).toBe("from-a-1\n")

    writeRel(wtA, "a.txt", "from-a-2\n")
    const again = await mgr.enable({
      taskId: "task-a",
      workspaceTaskId: "task-a",
      repo,
      worktreePath: wtA,
      branch: "feat/a",
    })
    expect(again.alreadyActive).toBe(true)
    expect(readRel(repo, "a.txt")).toBe("from-a-2\n")

    await mgr.disable({ taskId: "task-a" })
    const switched = await mgr.enable({
      taskId: "task-b",
      workspaceTaskId: "task-b",
      repo,
      worktreePath: wtB,
      branch: "feat/b",
    })
    expect(switched.active).toBe(true)
    expect(readRel(repo, "a.txt")).toBe("from-b\n")
  })

  test("recovers and restores from leftover baseline ref on disable --repo after unclean exit", async () => {
    writeRel(wtA, "a.txt", "crashed-sync\n")
    const mgr1 = new SpotlightManager({
      debounceMs: 500,
      watch: () => ({ close() {} }),
    })
    await mgr1.enable({ taskId: "task-a", workspaceTaskId: "task-a", repo, worktreePath: wtA, branch: "feat/a" })
    expect(readRel(repo, "a.txt")).toBe("crashed-sync\n")

    const mgr2 = makeManager(50)
    const recovered = await mgr2.disable({ repo })
    expect(recovered.stopped).toBe(true)
    expect(recovered.restored).toBe(true)
    expect(recovered.recovered).toBe(true)
    expect(readRel(repo, "a.txt")).toBe("a0\n")
    expect(git(repo, "status", "--porcelain")).toBe("")
    expect(spawnSync("git", ["rev-parse", "--verify", "-q", SPOTLIGHT_BASELINE_REF], { cwd: repo }).status).not.toBe(0)
  })

  test("closeAll stops active spotlights and restores main repo cleanly", async () => {
    writeRel(wtA, "a.txt", "before-shutdown\n")
    const mgr = makeManager(50)
    await mgr.enable({ taskId: "task-a", workspaceTaskId: "task-a", repo, worktreePath: wtA, branch: "feat/a" })
    expect(readRel(repo, "a.txt")).toBe("before-shutdown\n")

    await mgr.closeAll()
    expect(mgr.hasActive()).toBe(false)
    expect(readRel(repo, "a.txt")).toBe("a0\n")
    expect(git(repo, "status", "--porcelain")).toBe("")
  })
})
