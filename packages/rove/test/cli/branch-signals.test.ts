import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { parseShortstat, readBranchSignals, resolveBaseRef } from "@sma1lboy/rove-api/cli/api/review/branch-signals.ts"
import { afterEach, describe, expect, it } from "vitest"

const cleanups: string[] = []

afterEach(() => {
  while (cleanups.length) rmSync(cleanups.pop()!, { recursive: true, force: true })
})

function git(cwd: string, ...args: string[]): void {
  execFileSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=T", ...args], { cwd, stdio: "ignore" })
}

function makeRepo(): string {
  const repo = mkdtempSync(join(tmpdir(), "rove-branch-signals-"))
  cleanups.push(repo)
  git(repo, "init", "-q", "-b", "main")
  writeFileSync(join(repo, "a.txt"), "one\n")
  git(repo, "add", "a.txt")
  git(repo, "commit", "-q", "-m", "base")
  git(repo, "checkout", "-q", "-b", "rove/task")
  writeFileSync(join(repo, "a.txt"), "one\ntwo\n")
  writeFileSync(join(repo, "b.txt"), "new\n")
  git(repo, "add", "-A")
  git(repo, "commit", "-q", "-m", "attempt work")
  return repo
}

describe("parseShortstat", () => {
  it("tolerates missing clauses and the singular forms", () => {
    expect(parseShortstat(" 1 file changed, 1 insertion(+)")).toEqual({ files: 1, insertions: 1, deletions: 0 })
    expect(parseShortstat("")).toEqual({ files: 0, insertions: 0, deletions: 0 })
  })
})

describe("readBranchSignals", () => {
  it("reports ahead count + committed diffstat vs the local main base", async () => {
    const repo = makeRepo()
    const signals = await readBranchSignals(repo)
    expect(signals.baseRef).toBe("main")
    expect(signals.ahead).toBe(1)
    expect(signals.diff).toEqual({ files: 2, insertions: 2, deletions: 0 })
  })

  it("yields nulls (never throws) outside a git repo or with no base", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-branch-signals-plain-"))
    cleanups.push(dir)
    expect(await readBranchSignals(dir)).toEqual({ baseRef: null, ahead: null, behind: null, diff: null })
    expect(await readBranchSignals("")).toEqual({ baseRef: null, ahead: null, behind: null, diff: null })
    expect(await resolveBaseRef(dir)).toBeNull()
  })
})

describe("a ladder hit that shares no history with the branch", () => {
  function makeOrphanMainRepo(): { repo: string; worktree: string } {
    const repo = mkdtempSync(join(tmpdir(), "rove-branch-signals-orphan-"))
    cleanups.push(repo)
    git(repo, "init", "-q", "-b", "develop")
    writeFileSync(join(repo, "a.txt"), "one\n")
    git(repo, "add", "a.txt")
    git(repo, "commit", "-q", "-m", "develop base")
    git(repo, "checkout", "-q", "--orphan", "main")
    git(repo, "rm", "-rqf", ".")
    writeFileSync(join(repo, "OLD.md"), "old\n")
    git(repo, "add", "-A")
    git(repo, "commit", "-q", "-m", "abandoned main")
    git(repo, "checkout", "-q", "develop")
    const worktree = join(repo, "..", `${basename(repo)}-wt`)
    cleanups.push(worktree)
    git(repo, "worktree", "add", "-q", "-b", "task", worktree)
    writeFileSync(join(worktree, "one.txt"), "one\n")
    git(worktree, "add", "-A")
    git(worktree, "commit", "-q", "-m", "the ONE commit")
    return { repo, worktree }
  }

  it("skips it and measures against the base checkout's real branch", async () => {
    const { worktree } = makeOrphanMainRepo()
    const signals = await readBranchSignals(worktree)
    expect(signals.baseRef).toBe("develop")
    expect(signals.ahead).toBe(1)
    expect(signals.behind).toBe(0)
    expect(signals.diff).toEqual({ files: 1, insertions: 1, deletions: 0 })
  })

  it("finds a default branch the ladder never names (`trunk`, no remote)", async () => {
    const repo = mkdtempSync(join(tmpdir(), "rove-branch-signals-trunk-"))
    cleanups.push(repo)
    git(repo, "init", "-q", "-b", "trunk")
    writeFileSync(join(repo, "a.txt"), "one\n")
    git(repo, "add", "a.txt")
    git(repo, "commit", "-q", "-m", "trunk base")
    const worktree = join(repo, "..", `${basename(repo)}-wt`)
    cleanups.push(worktree)
    git(repo, "worktree", "add", "-q", "-b", "task", worktree)
    writeFileSync(join(worktree, "t.txt"), "t\n")
    git(worktree, "add", "-A")
    git(worktree, "commit", "-q", "-m", "task work")
    const signals = await readBranchSignals(worktree)
    expect(signals.baseRef).toBe("trunk")
    expect(signals.ahead).toBe(1)
  })
})

describe("readBranchSignals with a recorded baseRef", () => {
  function makeForkedRepo(): string {
    const repo = mkdtempSync(join(tmpdir(), "rove-branch-signals-forked-"))
    cleanups.push(repo)
    git(repo, "init", "-q", "-b", "main")
    writeFileSync(join(repo, "a.txt"), "one\n")
    git(repo, "add", "a.txt")
    git(repo, "commit", "-q", "-m", "base")
    git(repo, "checkout", "-q", "-b", "release/2.x")
    writeFileSync(join(repo, "release.txt"), "rel\n")
    git(repo, "add", "release.txt")
    git(repo, "commit", "-q", "-m", "release work")
    git(repo, "checkout", "-q", "-b", "rove/task")
    writeFileSync(join(repo, "task.txt"), "task\n")
    git(repo, "add", "task.txt")
    git(repo, "commit", "-q", "-m", "task work")
    return repo
  }

  it("measures against the recorded fork point instead of the guess", async () => {
    const repo = makeForkedRepo()
    const signals = await readBranchSignals(repo, "release/2.x")
    expect(signals.baseRef).toBe("release/2.x")
    expect(signals.ahead).toBe(1)
    expect(signals.diff).toEqual({ files: 1, insertions: 1, deletions: 0 })
    const guessed = await readBranchSignals(repo)
    expect(guessed.baseRef).toBe("main")
    expect(guessed.ahead).toBe(2)
  })

  it("counts both sides when the base moved on", async () => {
    const repo = makeForkedRepo()
    git(repo, "checkout", "-q", "main")
    for (const n of [1, 2, 3]) git(repo, "commit", "-q", "--allow-empty", "-m", `base ${n}`)
    git(repo, "checkout", "-q", "rove/task")
    expect(await readBranchSignals(repo)).toMatchObject({ baseRef: "main", ahead: 2, behind: 3 })
  })

  it("falls back to the guess when the recorded ref no longer resolves", async () => {
    const repo = makeForkedRepo()
    const signals = await readBranchSignals(repo, "deleted-branch")
    expect(signals.baseRef).toBe("main")
    expect(signals.ahead).toBe(2)
  })
})
