import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { isDirtyOutput } from "@sma1lboy/rove-core/orchestrator/dirty-paths.ts"
import { isDirty as landIsDirty } from "@sma1lboy/rove-core/orchestrator/land-preflight.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import { smallIgnoredPaths } from "@sma1lboy/rove-core/orchestrator/worktree/salvage-ignored.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { collectOrphans, markedPids } from "../../src/cli/doctor/doctor-orphans.ts"

const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@t",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@t",
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, env: GIT_ENV, encoding: "utf8" })
}

describe("a git-refused branch delete is reported, not swallowed", () => {
  let root: string
  let repo: string
  let worktree: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "rove-branch-kept-"))
    repo = join(root, "repo")
    worktree = join(root, "wt")
    execFileSync("mkdir", ["-p", repo])
    git(repo, "init", "-q", "-b", "main", ".")
    writeFileSync(join(repo, "f.txt"), "base\n")
    git(repo, "add", "-A")
    git(repo, "commit", "-qm", "base")
    git(repo, "worktree", "add", "-q", "-b", "feature", worktree)
    writeFileSync(join(worktree, "NEW.txt"), "work\n")
    git(worktree, "add", "-A")
    git(worktree, "commit", "-qm", "unmerged")
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it("hands back git's refusal for an unmerged branch instead of reporting success", async () => {
    const kept: { branch: string; reason: string }[] = []
    await new GitWorktreeManager().remove(worktree, {
      force: false,
      deleteBranch: true,
      onBranchKept: (k) => kept.push(k),
    })

    expect(kept).toHaveLength(1)
    expect(kept[0]?.branch).toBe("feature")
    expect(kept[0]?.reason).toMatch(/not fully merged/)
    expect(git(repo, "branch", "--format=%(refname:short)")).toContain("feature")
  })

  it("stays silent when the branch really did go away", async () => {
    git(repo, "checkout", "-q", "main")
    git(repo, "merge", "-q", "--no-ff", "-m", "merge", "feature")
    const kept: unknown[] = []
    await new GitWorktreeManager().remove(worktree, {
      force: false,
      deleteBranch: true,
      onBranchKept: (k) => kept.push(k),
    })
    expect(kept).toEqual([])
    expect(git(repo, "branch", "--format=%(refname:short)")).not.toContain("feature")
  })
})

describe("one definition of a dirty porcelain", () => {
  const newlineOnly = {
    isRemote: true,
    run: async () => ({ stdout: "\n", stderr: "", exitCode: 0 }),
    exists: async () => true,
  }

  it("gives all three call sites the same verdict on the same stdout", async () => {
    const manager = new GitWorktreeManager({
      execForRepo: () => newlineOnly as never,
      execForPath: () => newlineOnly as never,
      remoteBasePath: () => "/remote/base",
    })
    expect(await manager.isDirty("/remote/base/wt")).toBe(false)
    expect(await landIsDirty(newlineOnly as never, "/repo")).toBe(false)
    expect(isDirtyOutput("\n")).toBe(false)
  })
})

describe("an ignored-work probe that did not run is not an empty worktree", () => {
  const worktreePath = "/wt/x"

  function execWith(statusExit: number) {
    return {
      isRemote: false,
      exists: async () => true,
      run: async (argv: readonly string[]) =>
        argv[0] === "git"
          ? { stdout: "", stderr: "fatal: not a git repository", exitCode: statusExit }
          : { stdout: "", stderr: "", exitCode: 0 },
    }
  }

  it('reports "unknown" when `git status --ignored` exits non-zero', async () => {
    expect(await smallIgnoredPaths(execWith(128) as never, worktreePath)).toBe("unknown")
    expect(await smallIgnoredPaths(execWith(0) as never, worktreePath)).toEqual([])
  })

  it("refuses the removal rather than treating the unread listing as permission", async () => {
    const manager = new GitWorktreeManager()
    Object.defineProperty(manager, "ignoredWork", {
      value: async () => "unknown" as const,
      configurable: true,
    })
    Object.defineProperty(manager, "isDirty", { value: async () => false, configurable: true })
    const root = mkdtempSync(join(tmpdir(), "rove-ignored-unknown-"))
    try {
      const repo = join(root, "repo")
      const wt = join(root, "wt")
      execFileSync("mkdir", ["-p", repo])
      git(repo, "init", "-q", "-b", "main", ".")
      writeFileSync(join(repo, "f.txt"), "base\n")
      git(repo, "add", "-A")
      git(repo, "commit", "-qm", "base")
      git(repo, "worktree", "add", "-q", "-b", "feature", wt)
      writeFileSync(join(repo, ".git", "info", "exclude"), "HANDOFF.md\n")
      writeFileSync(join(wt, "HANDOFF.md"), "notes\n")

      await expect(manager.remove(wt, { force: false })).rejects.toThrow(/status --ignored failed/)
      expect(git(repo, "worktree", "list")).toContain(wt)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe("doctor's orphan sweep says so when it could not look", () => {
  const psRow = "4242     1  4000 01:00 1024 bun run something\n"

  it("reports a `ps eww` that never ran instead of a clean machine", async () => {
    const { orphans, error } = await collectOrphans(new Set(), {
      platform: "darwin",
      run: async (argv) => (argv[1] === "-A" ? { code: 0, stdout: psRow } : { code: 127, stdout: "" }),
    })
    expect(orphans).toEqual([])
    expect(error).toMatch(/could not read process environments/)
  })

  it("reports a refused /proc read, but not a process that simply exited", async () => {
    const enoent = Object.assign(new Error("ENOENT"), { code: "ENOENT" })
    const eacces = Object.assign(new Error("EACCES"), { code: "EACCES" })
    const gone = await markedPids([1], {
      platform: "linux",
      readEnviron: () => {
        throw enoent
      },
    })
    expect(gone.failed).toBeNull()

    const refused = await markedPids([1], {
      platform: "linux",
      readEnviron: () => {
        throw eacces
      },
    })
    expect(refused.failed).toMatch(/EACCES/)
  })
})
