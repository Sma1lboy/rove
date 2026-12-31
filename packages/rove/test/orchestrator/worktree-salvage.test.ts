import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { type ExecHost, LocalExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import { type SalvageRecord, salvageRef, salvageWorktree } from "@sma1lboy/rove-core/orchestrator/worktree/salvage.ts"
import { afterEach, beforeEach, expect, test } from "vitest"

let tmpRoot: string
let repo: string

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" })
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`)
  return r.stdout
}

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "rove-salvage-"))
  repo = path.join(tmpRoot, "repo")
  fs.mkdirSync(repo)
  git(repo, "init", "-q", ".")
  git(repo, "config", "user.email", "test@example.com")
  git(repo, "config", "user.name", "Test")
  fs.writeFileSync(path.join(repo, "tracked.txt"), "committed\n")
  fs.writeFileSync(path.join(repo, ".gitignore"), "node_modules/\n")
  git(repo, "add", "-A")
  git(repo, "commit", "-qm", "init")
})

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true })
})

function dirtyWorktree(branch: string): string {
  const wt = path.join(tmpRoot, branch)
  git(repo, "worktree", "add", "-q", wt, "-b", branch)
  fs.appendFileSync(path.join(wt, "tracked.txt"), "uncommitted edit\n")
  fs.writeFileSync(path.join(wt, "never-added.txt"), "brand new file\n")
  return wt
}

test("a force-removed worktree's uncommitted work is recoverable from the salvage ref", async () => {
  const wt = dirtyWorktree("feature")
  let salvaged: { ref: string; commit: string } | null = null

  await new GitWorktreeManager().remove(wt, {
    force: true,
    onSalvage: (record) => {
      salvaged = record
    },
  })

  expect(fs.existsSync(wt)).toBe(false)
  const record = salvaged as { ref: string; commit: string } | null
  expect(record).not.toBeNull()
  expect(record?.ref).toMatch(/^refs\/rove\/salvage\/feature-\d{8}T\d{6}Z$/)

  expect(git(repo, "show", `${record?.ref}:never-added.txt`)).toBe("brand new file\n")
  expect(git(repo, "show", `${record?.ref}:tracked.txt`)).toBe("committed\nuncommitted edit\n")

  expect(git(repo, "for-each-ref", "refs/rove/salvage", "--format=%(refname)")).toContain(record?.ref)
})

test("a new repository without a commit inside the worktree does not cost the rest of the salvage", async () => {
  const wt = dirtyWorktree("nested")
  fs.mkdirSync(path.join(wt, "fresh"))
  fs.writeFileSync(path.join(wt, "fresh", "x.txt"), "x\n")
  git(path.join(wt, "fresh"), "init", "-q")
  const salvaged: SalvageRecord[] = []

  await new GitWorktreeManager().remove(wt, { force: true, onSalvage: (record) => record && salvaged.push(record) })

  expect(salvaged[0]?.uncaptured).toEqual(["fresh"])
  expect(git(repo, "show", `${salvaged[0]?.ref}:never-added.txt`)).toBe("brand new file\n")
})

test("a bulk ignored tree stays out of the snapshot", async () => {
  const wt = dirtyWorktree("ignored")
  fs.mkdirSync(path.join(wt, "node_modules"))
  fs.writeFileSync(path.join(wt, "node_modules", "big.bin"), Buffer.alloc(70 * 1024 * 1024))

  let salvaged: { ref: string; commit: string } | null = null
  await new GitWorktreeManager().remove(wt, {
    force: true,
    onSalvage: (record) => {
      salvaged = record
    },
  })

  const ref = (salvaged as { ref: string } | null)?.ref
  expect(git(repo, "ls-tree", "-r", "--name-only", String(ref))).not.toContain("node_modules")
  expect(git(repo, "show", `${ref}:never-added.txt`)).toBe("brand new file\n")
})

test("a clean worktree salvages nothing", async () => {
  const wt = path.join(tmpRoot, "clean")
  git(repo, "worktree", "add", "-q", wt, "-b", "clean")

  let called = false
  let salvaged: { ref: string } | null = null
  await new GitWorktreeManager().remove(wt, {
    force: true,
    onSalvage: (r) => {
      called = true
      salvaged = r
    },
  })

  expect(called).toBe(true)
  expect(salvaged).toBeNull()
  expect(git(repo, "for-each-ref", "refs/rove/salvage", "--format=%(refname)").trim()).toBe("")
})

test("an unforced removal of a clean worktree takes no snapshot", async () => {
  const wt = path.join(tmpRoot, "quiet")
  git(repo, "worktree", "add", "-q", wt, "-b", "quiet")

  let called = false
  await new GitWorktreeManager().remove(wt, {
    onSalvage: () => {
      called = true
    },
  })

  expect(called).toBe(false)
})

test("a submodule's uncommitted work is reported as uncaptured, not silently missed", async () => {
  const child = path.join(tmpRoot, "child")
  fs.mkdirSync(child)
  git(child, "init", "-q", ".")
  git(child, "config", "user.email", "test@example.com")
  git(child, "config", "user.name", "Test")
  fs.writeFileSync(path.join(child, "c.txt"), "child\n")
  git(child, "add", "-A")
  git(child, "commit", "-qm", "child init")

  git(repo, "-c", "protocol.file.allow=always", "submodule", "add", "-q", child, "vendor/child")
  git(repo, "commit", "-qm", "add submodule")

  const wt = path.join(tmpRoot, "sub")
  git(repo, "worktree", "add", "-q", wt, "-b", "sub")
  git(wt, "-c", "protocol.file.allow=always", "submodule", "update", "-q", "--init")
  fs.writeFileSync(path.join(wt, "vendor", "child", "subwork.txt"), "SUBWORK\n")

  let salvaged: { ref: string; uncaptured: readonly string[] } | null = null
  await new GitWorktreeManager().remove(wt, {
    force: true,
    onSalvage: (record) => {
      salvaged = record as typeof salvaged
    },
  })

  const record = salvaged as unknown as { ref: string; uncaptured: readonly string[] } | null
  expect(record?.ref).toBeTruthy()
  expect(git(repo, "ls-tree", "-r", "--name-only", record?.ref as string)).not.toContain("subwork.txt")
  expect(record?.uncaptured).toEqual(["vendor/child"])
})

test("a tracked file that .gitignore also matches keeps its uncommitted edits", async () => {
  fs.mkdirSync(path.join(repo, "dist"))
  fs.writeFileSync(path.join(repo, "dist", "README.md"), "committed\n")
  fs.writeFileSync(path.join(repo, "server.log"), "committed\n")
  fs.writeFileSync(path.join(repo, ".gitignore"), "node_modules/\ndist/\n*.log\n")
  git(repo, "add", "-A", "-f")
  git(repo, "commit", "-qm", "track files the ignore rules also match")

  const wt = path.join(tmpRoot, "tracked-ignored")
  git(repo, "worktree", "add", "-q", wt, "-b", "tracked-ignored")
  fs.appendFileSync(path.join(wt, "dist", "README.md"), "uncommitted edit\n")
  fs.appendFileSync(path.join(wt, "server.log"), "uncommitted edit\n")

  let salvaged: { ref: string } | null = null
  await new GitWorktreeManager().remove(wt, {
    force: true,
    onSalvage: (record) => {
      salvaged = record
    },
  })

  expect(fs.existsSync(wt)).toBe(false)
  const ref = (salvaged as unknown as { ref: string } | null)?.ref
  expect(ref).toBeTruthy()
  expect(git(repo, "show", `${ref}:dist/README.md`)).toBe("committed\nuncommitted edit\n")
  expect(git(repo, "show", `${ref}:server.log`)).toBe("committed\nuncommitted edit\n")
  expect(git(repo, "diff", "--stat", `${ref}^`, ref as string)).not.toContain("deletion")
})

test("two salvages in the same second both stay recoverable", async () => {
  const exec = new LocalExecHost()
  const deps = {
    runGit: async (e: ExecHost, args: readonly string[], opts: { cwd: string; env?: Record<string, string> }) => {
      const r = await e.run(["git", ...args], opts)
      return { stdout: r.stdout, stderr: r.stderr, exitCode: r.exitCode }
    },
  }
  const now = new Date("2026-01-02T03:04:05Z")
  const salvageOf = async (branch: string, content: string): Promise<string> => {
    const wt = path.join(tmpRoot, branch.replace("/", "_"))
    git(repo, "worktree", "add", "-q", wt, "-b", branch)
    fs.writeFileSync(path.join(wt, "only.txt"), `${content}\n`)
    return ((await salvageWorktree(deps, exec, wt, { now })).record as SalvageRecord).ref
  }

  const refs = [await salvageOf("feat/login", "WORK-A"), await salvageOf("feat-login", "WORK-B")]

  expect(new Set(refs).size).toBe(2)
  expect(git(repo, "show", `${refs[0]}:only.txt`)).toBe("WORK-A\n")
  expect(git(repo, "show", `${refs[1]}:only.txt`)).toBe("WORK-B\n")
  expect(git(repo, "for-each-ref", "refs/rove/salvage", "--format=%(refname)").trim().split("\n")).toHaveLength(2)
})

test("a non-ASCII branch name survives into the salvage ref", () => {
  expect(salvageRef("修复/登录问题", new Date("2026-01-02T03:04:05Z"))).toBe(
    "refs/rove/salvage/修复-登录问题-20260102T030405Z",
  )
})
