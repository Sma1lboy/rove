import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { landPreflight } from "@sma1lboy/rove-core/orchestrator/land-preflight.ts"
import { landOutlook } from "@sma1lboy/rove-core/orchestrator/worktree/land-outlook.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { afterEach, beforeEach, describe, expect, test } from "vitest"

let tmpRoot: string
let repo: string

function git(args: string[], cwd: string): void {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" })
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr || r.stdout}`)
}

function task(over: Partial<Task> = {}): Task {
  return {
    id: toTaskId("01TESTTESTTESTTESTTESTTEST"),
    title: "t",
    repo,
    branch: "feat",
    worktreePath: "",
    status: "idle",
    vendor: "claude",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...over,
  } as Task
}

function branchOneAhead(): void {
  git(["checkout", "-b", "feat"], repo)
  fs.writeFileSync(path.join(repo, "b.txt"), "feat\n")
  git(["add", "."], repo)
  git(["commit", "-m", "feat commit"], repo)
  git(["checkout", "main"], repo)
}

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "rove-preflight-"))
  repo = path.join(tmpRoot, "repo")
  fs.mkdirSync(repo)
  git(["init", "-b", "main"], repo)
  git(["config", "user.email", "t@t.t"], repo)
  git(["config", "user.name", "t"], repo)
  fs.writeFileSync(path.join(repo, "a.txt"), "base\n")
  git(["add", "."], repo)
  git(["commit", "-m", "base"], repo)
})

afterEach(() => {
  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  } catch {}
})

describe("landPreflight", () => {
  test("names the destination and counts the commits that would land", async () => {
    branchOneAhead()
    const pf = await landPreflight(task())
    expect(pf).toMatchObject({ branch: "feat", landedOn: "main", ahead: 1, baseDirty: false })
    expect(pf.refusal).toBeUndefined()
  })

  test("the destination is the base checkout's CURRENT branch, not the default one", async () => {
    branchOneAhead()
    git(["checkout", "-b", "scratch-base"], repo)
    const pf = await landPreflight(task())
    expect(pf.landedOn).toBe("scratch-base")
    expect(pf.refusal).toBeUndefined()
  })

  test("detached base checkout refuses with DETACHED_HEAD and no branch to name", async () => {
    branchOneAhead()
    git(["checkout", "--detach"], repo)
    const pf = await landPreflight(task())
    expect(pf.refusal).toBe("DETACHED_HEAD")
    expect(pf.landedOn).toBe("")
  })

  test("an UNBORN base checkout is not detached — it says it has no commits yet", async () => {
    const empty = path.join(tmpRoot, "empty")
    fs.mkdirSync(empty)
    git(["init", "-b", "main"], empty)
    git(["config", "user.email", "t@t.t"], empty)
    git(["config", "user.name", "t"], empty)
    const wt = path.join(tmpRoot, "empty-wt")
    git(["worktree", "add", "-b", "feat", wt], empty)
    fs.writeFileSync(path.join(wt, "a.txt"), "work\n")
    git(["add", "."], wt)
    git(["commit", "-m", "work"], wt)

    const pf = await landPreflight(task({ repo: empty, worktreePath: wt }))
    expect(pf.refusal).toBe("UNBORN_BASE")
    expect(pf.landedOn).toBe("main")
    expect(pf.message).toContain("no commits yet")
  })

  test("a base dir git cannot read at all is not reported as detached either", async () => {
    branchOneAhead()
    const notARepo = path.join(tmpRoot, "plain")
    fs.mkdirSync(notARepo)
    const pf = await landPreflight(task({ repo: notARepo }))
    expect(pf.refusal).toBe("UNREADABLE_BASE")
  })

  test("base already on the task's branch refuses with SAME_BRANCH", async () => {
    branchOneAhead()
    git(["checkout", "feat"], repo)
    expect((await landPreflight(task())).refusal).toBe("SAME_BRANCH")
  })

  test("dirty base refuses with MAIN_CHECKOUT_DIRTY, and still reports the count", async () => {
    branchOneAhead()
    fs.writeFileSync(path.join(repo, "a.txt"), "edited\n")
    const pf = await landPreflight(task())
    expect(pf).toMatchObject({ refusal: "MAIN_CHECKOUT_DIRTY", baseDirty: true, landedOn: "main", ahead: 1 })
    expect(pf).toMatchObject({ baseDir: repo, dirtyFiles: ["a.txt"] })
  })

  test("a branch git cannot resolve refuses with MISSING_REF and no count", async () => {
    branchOneAhead()
    git(["branch", "-m", "feat", "feat-renamed"], repo)
    const pf = await landPreflight(task())
    expect(pf.refusal).toBe("MISSING_REF")
    expect(pf.ahead).toBeUndefined()
  })

  test("zero commits ahead with a dirty worktree names the uncommitted files", async () => {
    const wt = path.join(tmpRoot, "wt")
    git(["worktree", "add", "-b", "feat", wt], repo)
    fs.writeFileSync(path.join(wt, "uncommitted.txt"), "work\n")
    const pf = await landPreflight(task({ worktreePath: wt }))
    expect(pf.refusal).toBe("EMPTY_BRANCH_DIRTY_WORKTREE")
    expect(pf.dirtyFiles).toContain("uncommitted.txt")
  })

  test("a refusal carries the message the land itself would have thrown", async () => {
    git(["branch", "feat"], repo)
    const pf = await landPreflight(task())
    expect(pf.message).toContain("EMPTY_BRANCH")
    expect(pf.message).toContain("feat")
  })

  test("a merged branch reads as landed until it has a new commit; one never committed to does not", async () => {
    git(["branch", "untouched"], repo)
    branchOneAhead()
    git(["merge", "--no-ff", "-m", "Land feat", "feat"], repo)
    expect(await landPreflight(task())).toMatchObject({ ahead: 0, refusal: "EMPTY_BRANCH", landed: true })
    expect((await landPreflight(task({ branch: "untouched" }))).landed).toBeUndefined()
    git(["checkout", "feat"], repo)
    git(["commit", "--allow-empty", "-m", "more"], repo)
    git(["checkout", "main"], repo)
    const again = await landPreflight(task())
    expect(again.ahead).toBe(1)
    expect(again.landed).toBeUndefined()
  })
})

describe("landOutlook", () => {
  const at = { branch: "feat", landedOn: "main" }

  test("names the files that would conflict and leaves both checkouts as they were", async () => {
    git(["checkout", "-b", "feat"], repo)
    fs.writeFileSync(path.join(repo, "a.txt"), "feat\n")
    git(["commit", "-am", "feat"], repo)
    git(["checkout", "main"], repo)
    fs.writeFileSync(path.join(repo, "a.txt"), "main\n")
    git(["commit", "-am", "main"], repo)
    expect(await landOutlook(task(), at, false)).toEqual({ conflicts: ["a.txt"] })
    expect((await landPreflight(task())).baseDirty).toBe(false)
  })

  test("says when the worktree stays, and why; a clean one of its own goes", async () => {
    const wt = path.join(tmpRoot, "wt")
    git(["worktree", "add", "-b", "feat", wt], repo)
    fs.writeFileSync(path.join(wt, ".gitignore"), "*.env\n")
    git(["add", "."], wt)
    git(["commit", "-m", "feat"], wt)
    const mine = task({ worktreePath: wt })
    expect(await landOutlook(mine, at, false)).toEqual({})
    expect(await landOutlook(mine, at, true)).toEqual({ keeps: { why: "shared" } })
    fs.writeFileSync(path.join(wt, "key.env"), "k\n")
    expect(await landOutlook(mine, at, false)).toEqual({ keeps: { why: "ignored", files: ["key.env"] } })
    fs.writeFileSync(path.join(wt, "b.txt"), "b\n")
    expect(await landOutlook(mine, at, false)).toEqual({ keeps: { why: "uncommitted", files: ["b.txt"] } })
  })
})
