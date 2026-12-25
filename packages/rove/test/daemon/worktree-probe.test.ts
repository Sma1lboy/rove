
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  readHeadSha,
  readRefSha,
  resolveGitDirs,
  worktreeFingerprint,
} from "@sma1lboy/rove-daemon/daemon/worktree/worktree-probe.ts"
import { afterAll, beforeAll, describe, expect, test } from "vitest"

const AUTHOR = ["-c", "user.email=t@t", "-c", "user.name=t"]
const dirs: string[] = []

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim()
}

function newRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), "rove-probe-"))
  dirs.push(dir)
  git(dir, "init", "-q", "-b", "main", ".")
  mkdirSync(join(dir, "src", "deep"), { recursive: true })
  writeFileSync(join(dir, "src", "deep", "f.ts"), "base\n")
  writeFileSync(join(dir, "root.txt"), "root\n")
  git(dir, "add", "-A")
  git(dir, ...AUTHOR, "commit", "-qm", "init")
  return dir
}

function pause(): void {
  execFileSync("sleep", ["1.1"])
}

describe("worktreeFingerprint", () => {
  let repo: string

  beforeAll(() => {
    repo = newRepo()
  })
  afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
  })

  test("is null for a directory that is not a git checkout", () => {
    const plain = mkdtempSync(join(tmpdir(), "rove-probe-plain-"))
    dirs.push(plain)
    expect(worktreeFingerprint(plain)).toBeNull()
  })

  test("moves when a file is staged", () => {
    const before = worktreeFingerprint(repo)
    pause()
    writeFileSync(join(repo, "staged.txt"), "s\n")
    git(repo, "add", "staged.txt")
    expect(worktreeFingerprint(repo)).not.toBe(before)
  })

  test("moves when HEAD commits", () => {
    const before = worktreeFingerprint(repo)
    pause()
    git(repo, ...AUTHOR, "commit", "-qm", "second")
    expect(worktreeFingerprint(repo)).not.toBe(before)
  })

  test("moves when a default base ref moves, even with no recorded baseRef", () => {
    git(repo, "branch", "-f", "otherbase", "HEAD")
    git(repo, "checkout", "-q", "-b", "work")
    const before = worktreeFingerprint(repo)
    pause()
    git(
      repo,
      "update-ref",
      "refs/heads/main",
      git(repo, ...AUTHOR, "commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", "advance"),
    )
    expect(worktreeFingerprint(repo)).not.toBe(before)
  })

  test("moves when an entry is created in the worktree root", () => {
    const before = worktreeFingerprint(repo)
    pause()
    writeFileSync(join(repo, "brand-new.txt"), "n\n")
    expect(worktreeFingerprint(repo)).not.toBe(before)
  })

  test("does NOT move for a content edit of an existing file — the blind spot", () => {
    const before = worktreeFingerprint(repo)
    pause()
    writeFileSync(join(repo, "root.txt"), "root edited\n")
    writeFileSync(join(repo, "src", "deep", "f.ts"), "nested edited\n")
    expect(worktreeFingerprint(repo)).toBe(before)
    expect(git(repo, "status", "--porcelain=v1")).toContain("root.txt")
  })

  test("works for a LINKED worktree, whose .git is a file", () => {
    const linked = join(repo, "..", `linked-${Date.now()}`)
    git(repo, "worktree", "add", "-q", "-b", "linkedbr", linked)
    dirs.push(linked)
    const probeDirs = resolveGitDirs(linked)
    expect(probeDirs).not.toBeNull()
    expect(probeDirs?.gitDir).not.toBe(probeDirs?.commonDir)
    expect(worktreeFingerprint(linked)).not.toBeNull()
    expect(readHeadSha(probeDirs as NonNullable<typeof probeDirs>)).toBe(git(linked, "rev-parse", "HEAD"))
    git(repo, "worktree", "remove", "--force", linked)
  })

  test("does not move when a fetch brings nothing new or refs are packed, and still moves when the packed base does", () => {
    const linked = join(repo, "..", `linked-fetch-${Date.now()}`)
    git(repo, "worktree", "add", "-q", "-b", "linkedfetch", linked)
    dirs.push(linked)
    git(repo, "update-ref", "refs/remotes/origin/main", git(repo, "rev-parse", "HEAD"))
    const before = worktreeFingerprint(linked)
    pause()
    git(repo, "fetch", "-q", ".", "HEAD")
    git(linked, "fetch", "-q", ".", "HEAD")
    expect(worktreeFingerprint(linked)).toBe(before)
    git(repo, "pack-refs", "--all")
    expect(worktreeFingerprint(linked)).toBe(before)
    pause()
    const next = git(repo, ...AUTHOR, "commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", "advance")
    git(repo, "update-ref", "refs/remotes/origin/main", next)
    git(repo, "pack-refs", "--all")
    expect(worktreeFingerprint(linked)).not.toBe(before)
    git(repo, "worktree", "remove", "--force", linked)
  })

  test("a linked worktree moves when its own branch or the shared base ref moves", () => {
    const linked = join(repo, "..", `linked-moves-${Date.now()}`)
    git(repo, "worktree", "add", "-q", "-b", "linkedmoves", linked)
    dirs.push(linked)
    const before = worktreeFingerprint(linked, undefined, new Map())
    pause()
    writeFileSync(join(linked, "new.txt"), "x\n")
    git(linked, "add", "-A")
    git(linked, ...AUTHOR, "commit", "-qm", "in the linked worktree")
    const committed = worktreeFingerprint(linked, undefined, new Map())
    expect(committed).not.toBe(before)
    pause()
    git(repo, "update-ref", "refs/remotes/origin/main", git(linked, "rev-parse", "HEAD"))
    expect(worktreeFingerprint(linked, undefined, new Map())).not.toBe(committed)
    git(repo, "worktree", "remove", "--force", linked)
  })
})

describe("ref reads", () => {
  let repo: string

  beforeAll(() => {
    repo = newRepo()
  })

  test("readRefSha finds a branch both loose and packed", () => {
    const probeDirs = resolveGitDirs(repo) as NonNullable<ReturnType<typeof resolveGitDirs>>
    const expected = git(repo, "rev-parse", "main")
    expect(readRefSha(probeDirs, "main")).toBe(expected)
    git(repo, "pack-refs", "--all")
    expect(readRefSha(probeDirs, "main")).toBe(expected)
  })

  test("readRefSha reads a packed ref when the git-dir path contains a 'refs' substring", () => {
    const parent = mkdtempSync(join(tmpdir(), "rove-probe-andrefs-"))
    dirs.push(parent)
    const nested = join(parent, "prefs", "proj")
    mkdirSync(nested, { recursive: true })
    git(nested, "init", "-q", "-b", "main", ".")
    writeFileSync(join(nested, "f.txt"), "x\n")
    git(nested, "add", "-A")
    git(nested, ...AUTHOR, "commit", "-qm", "init")
    git(nested, "pack-refs", "--all")

    const probeDirs = resolveGitDirs(nested) as NonNullable<ReturnType<typeof resolveGitDirs>>
    expect(probeDirs.gitDir).toContain("refs")
    expect(readRefSha(probeDirs, "main")).toBe(git(nested, "rev-parse", "main"))
  })
})
