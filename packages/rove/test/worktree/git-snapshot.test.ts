import { spawnSync } from "node:child_process"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import {
  getCurrentBranch,
  isPlainFolder,
  listLocalBranches,
  validateRepoPath,
} from "@sma1lboy/rove-core/worktree/git-snapshot.ts"
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest"

let root: string
let repo: string
let notRepo: string
let plainFile: string
let emptyRepo: string
let subdir: string

function git(cwd: string, ...args: string[]): void {
  const out = spawnSync("git", args, { cwd, encoding: "utf-8" })
  if (out.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${out.stderr}`)
}

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "rove-git-snapshot-test-"))
  repo = path.join(root, "repo")
  notRepo = path.join(root, "not-repo")
  plainFile = path.join(root, "file.txt")
  emptyRepo = path.join(root, "empty-repo")
  subdir = path.join(repo, "packages", "app")
  fs.mkdirSync(repo)
  fs.mkdirSync(notRepo)
  fs.writeFileSync(plainFile, "x")
  git(repo, "init", "-b", "zeta")
  git(repo, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "--allow-empty", "-m", "init")
  for (const b of ["develop", "master", "main", "feature-x"]) git(repo, "branch", b)
  fs.mkdirSync(emptyRepo)
  git(emptyRepo, "init", "-b", "main")
  fs.mkdirSync(subdir, { recursive: true })
})

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true })
})

describe("validateRepoPath", () => {
  it("names the failure: missing path, non-directory, non-repo", () => {
    expect(validateRepoPath("")).toBe("repo path is required")
    expect(validateRepoPath(path.join(root, "missing"))).toContain("path does not exist")
    expect(validateRepoPath(plainFile)).toContain("not a directory")
    const nonRepo = validateRepoPath(notRepo)
    expect(nonRepo).toContain("isn't a git repository")
    expect(nonRepo).toContain("git init")
  })

  it("tells a plain folder, which takes a session without a worktree, from a repo or a bad path", () => {
    expect(isPlainFolder(notRepo)).toBe(true)
    expect([repo, emptyRepo, subdir, plainFile, path.join(root, "missing"), ""].map(isPlainFolder)).toEqual(
      Array(6).fill(false),
    )
  })

  it("returns null for a usable git repo", () => {
    expect(validateRepoPath(repo)).toBeNull()
  })

  it("rejects a repo with no commits, and says so", () => {
    const reason = validateRepoPath(emptyRepo)
    expect(reason).not.toBeNull()
    expect(reason).toContain("no commits")
    expect(reason).not.toContain("isn't a git repository")
  })

  it("still accepts a subdirectory of a committed repo", () => {
    expect(validateRepoPath(subdir)).toBeNull()
  })

  it("says git is missing, not that the folder isn't a repo, when git is absent", () => {
    fs.mkdirSync(path.join(root, "no-bin"), { recursive: true })
    vi.stubEnv("PATH", path.join(root, "no-bin"))
    onTestFinished(() => {
      vi.unstubAllEnvs()
    })
    const reason = validateRepoPath(repo)
    expect(reason).not.toBeNull()
    expect(reason).toContain("git")
    expect(reason).not.toContain("isn't a git repository")
    expect(reason).not.toContain("git init")
  })
})

describe("getCurrentBranch", () => {
  it("reads the checked-out branch", () => {
    expect(getCurrentBranch(repo)).toBe("zeta")
  })

  it("degrades to null for non-repos and empty input", () => {
    expect(getCurrentBranch(notRepo)).toBeNull()
    expect(getCurrentBranch("")).toBeNull()
  })

  it('degrades to null on a detached HEAD, which git reports as the name "HEAD"', () => {
    git(repo, "checkout", "--detach")
    onTestFinished(() => git(repo, "checkout", "zeta"))
    expect(getCurrentBranch(repo)).toBeNull()
  })
})

describe("listLocalBranches", () => {
  it("sorts default branches first: main, master, develop, then the rest", () => {
    expect(listLocalBranches(repo)).toEqual(["main", "master", "develop", "feature-x", "zeta"])
  })

  it("degrades to [] for non-repos and empty input", () => {
    expect(listLocalBranches(notRepo)).toEqual([])
    expect(listLocalBranches("")).toEqual([])
  })
})
