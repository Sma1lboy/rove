import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { landTaskWithCleanup } from "@sma1lboy/rove-core/orchestrator/land.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { afterEach, beforeEach, expect, test } from "vitest"

let tmpRoot: string
let repo: string

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" })
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr || r.stdout}`)
  return r.stdout
}

function task(branch: string, worktreePath: string): Task {
  const now = new Date().toISOString()
  return {
    id: toTaskId("t-anchor"),
    kind: "task",
    repo,
    title: "anchor",
    branch,
    worktreePath,
    status: "backlog",
    createdAt: now,
    updatedAt: now,
  }
}

function reachable(sha: string): boolean {
  return git(repo, "rev-list", "--all")
    .split("\n")
    .some((l) => l.trim() === sha)
}

function deps() {
  return { worktrees: new GitWorktreeManager(), clearWorktreePath: async () => {} }
}

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "rove-anchor-"))
  repo = path.join(tmpRoot, "repo")
  fs.mkdirSync(repo)
  git(repo, "init", "-b", "main", ".")
  git(repo, "config", "user.email", "t@t.t")
  git(repo, "config", "user.name", "t")
  fs.writeFileSync(path.join(repo, "a.txt"), "base\n")
  git(repo, "add", "-A")
  git(repo, "commit", "-qm", "base")
})

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true })
})

function worktreeWithCommits(branch: string, count: number): { wt: string; tip: string; shas: string[] } {
  const wt = path.join(tmpRoot, branch)
  git(repo, "worktree", "add", "-q", wt, "-b", branch)
  const shas: string[] = []
  for (let i = 1; i <= count; i++) {
    fs.appendFileSync(path.join(wt, "work.txt"), `work ${i}\n`)
    git(wt, "add", "-A")
    git(wt, "commit", "-qm", `commit ${i}`)
    shas.push(git(wt, "rev-parse", "HEAD").trim())
  }
  return { wt, tip: shas[shas.length - 1] as string, shas }
}

test("squash land with --delete-branch keeps every original commit reachable", async () => {
  const { wt, tip, shas } = worktreeWithCommits("feature", 12)

  const res = await landTaskWithCleanup(
    task("feature", wt),
    { strategy: "squash", deleteBranch: true, removeWorktree: true },
    deps(),
  )

  expect(res.strategy).toBe("squash")
  expect(fs.existsSync(wt)).toBe(false)
  expect(git(repo, "branch", "--list", "feature").trim()).toBe("")

  expect(res.branchAnchor?.ref).toMatch(/^refs\/rove\/salvage\/feature-/)
  expect(res.branchAnchor?.commit).toBe(tip)

  expect(shas.filter((sha) => !reachable(sha))).toEqual([])
  expect(git(repo, "rev-list", "--count", `${res.branchAnchor?.ref}`).trim()).toBe("13")

  git(repo, "branch", "recovered", res.branchAnchor?.ref as string)
  expect(git(repo, "log", "--oneline", "recovered").split("\n").filter(Boolean)).toHaveLength(13)
})

test("merge land with --delete-branch writes no anchor — the merge commit already reaches the tip", async () => {
  const { wt, tip } = worktreeWithCommits("merged", 3)

  const res = await landTaskWithCleanup(
    task("merged", wt),
    { strategy: "merge", deleteBranch: true, removeWorktree: true },
    deps(),
  )

  expect(git(repo, "branch", "--list", "merged").trim()).toBe("")
  expect(res.branchAnchor).toBeUndefined()
  expect(git(repo, "for-each-ref", "refs/rove/salvage").trim()).toBe("")
  expect(reachable(tip)).toBe(true)
})

test("a plain deleteBranch on an unlanded branch anchors its tip", async () => {
  const { wt, tip } = worktreeWithCommits("unlanded", 2)
  git(repo, "worktree", "remove", "--force", wt)
  let anchored: { ref: string; commit: string } | null = null

  await new GitWorktreeManager().deleteBranch(repo, "unlanded", {
    force: true,
    onAnchor: (record) => {
      anchored = record
    },
  })

  expect(git(repo, "branch", "--list", "unlanded").trim()).toBe("")
  expect(anchored).not.toBeNull()
  expect((anchored as unknown as { commit: string }).commit).toBe(tip)
  expect(reachable(tip)).toBe(true)
})
