import { execSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { WorktreeResidue } from "@sma1lboy/rove-core/orchestrator/worktree/manager-remove.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"

let root: string
let repo: string
let manager: GitWorktreeManager
let managedRoot: string
let previousHome: string | undefined
const locked: string[] = []

const gitEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@t",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@t",
}

function undeletableWorktree(name: string, branch: string): string {
  const wt = join(managedRoot, name)
  execSync(`git worktree add -q ${JSON.stringify(wt)} -b ${branch}`, { cwd: repo, env: gitEnv })
  const fixture = join(wt, "fixture")
  mkdirSync(fixture, { recursive: true })
  writeFileSync(join(fixture, "keep.txt"), "x")
  chmodSync(fixture, 0o555)
  locked.push(fixture)
  return wt
}

function registered(worktreePath: string): boolean {
  const out = execSync("git worktree list --porcelain", { cwd: repo, env: gitEnv, encoding: "utf8" })
  return out.split("\n").some((l) => l === `worktree ${worktreePath}` || l === `worktree ${realpathSync(repo)}/../x`)
}

beforeAll(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "rove-wt-partial-")))
  previousHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = root
  managedRoot = join(root, ".rove", "worktrees", "repo-0123456789ab")
  mkdirSync(managedRoot, { recursive: true })
  repo = join(root, "repo")
  mkdirSync(repo)
  execSync("git init -q -b main && git commit -q --allow-empty -m init", { cwd: repo, env: gitEnv })
  manager = new GitWorktreeManager()
})

afterEach(() => {
  for (const p of locked.splice(0)) {
    try {
      chmodSync(p, 0o755)
    } catch {}
  }
})

afterAll(() => {
  if (previousHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = previousHome
  rmSync(root, { recursive: true, force: true })
})

describe("remove() when git deregisters but cannot delete", () => {
  it("resolves and reports the leftover directory instead of throwing", async () => {
    const wt = undeletableWorktree("wt-locked", "rove/locked")
    const seen: WorktreeResidue[] = []

    await expect(manager.remove(wt, { force: true, onResidue: (r) => seen.push(r) })).resolves.toBeUndefined()

    expect(seen).toHaveLength(1)
    expect(seen[0].path).toBe(wt)
    expect(seen[0].reason).toMatch(/Permission denied/)

    expect(registered(wt)).toBe(false)
    expect(existsSync(wt)).toBe(true)
  })

  it("does NOT delete the leftover directory — it is reported, not cleaned up", async () => {
    const wt = undeletableWorktree("wt-keep", "rove/keep")
    await manager.remove(wt, { force: true, onResidue: () => {} })
    expect(existsSync(join(wt, "fixture", "keep.txt"))).toBe(true)
  })

  it("a second call converges instead of `is not a working tree`", async () => {
    const wt = undeletableWorktree("wt-retry", "rove/retry")
    await manager.remove(wt, { force: true, onResidue: () => {} })

    const second: WorktreeResidue[] = []
    await expect(manager.remove(wt, { force: true, onResidue: (r) => second.push(r) })).resolves.toBeUndefined()
    expect(second).toHaveLength(1)
    expect(second[0].path).toBe(wt)
  })

  it("still deletes the branch on the opt-in — the residue is not a live worktree", async () => {
    const wt = undeletableWorktree("wt-branch", "rove/residue-branch")
    await manager.remove(wt, { force: true, deleteBranch: true, onResidue: () => {} })
    const out = execSync('git branch --list "rove/residue-branch"', { cwd: repo, env: gitEnv, encoding: "utf8" })
    expect(out.trim()).toBe("")
  })

  it("a residue under a managed root is never swept into the orphan rm -rf", async () => {
    const wt = join(managedRoot, "residue-in-root")
    execSync(`git worktree add -q ${JSON.stringify(wt)} -b rove/residue-in-root`, { cwd: repo, env: gitEnv })
    const fixture = join(wt, "fixture")
    mkdirSync(fixture, { recursive: true })
    writeFileSync(join(fixture, "keep.txt"), "precious")
    chmodSync(fixture, 0o555)
    locked.push(fixture)

    await manager.remove(wt, { force: true, onResidue: () => {} })
    const second: WorktreeResidue[] = []
    await manager.remove(wt, { force: true, onResidue: (r) => second.push(r) })

    expect(second).toHaveLength(1)
    expect(existsSync(join(fixture, "keep.txt"))).toBe(true)
  })

  it("converges on a retry even where git unlinked the `.git` pointer first", async () => {
    const wt = join(managedRoot, "no-pointer")
    execSync(`git worktree add -q ${JSON.stringify(wt)} -b rove/no-pointer`, { cwd: repo, env: gitEnv })
    const fixture = join(wt, "fixture")
    mkdirSync(fixture, { recursive: true })
    writeFileSync(join(fixture, "keep.txt"), "precious")
    chmodSync(fixture, 0o555)
    locked.push(fixture)

    await manager.remove(wt, { force: true, onResidue: () => {} })
    rmSync(join(wt, ".git"), { force: true })

    const second: WorktreeResidue[] = []
    await expect(manager.remove(wt, { force: true, onResidue: (r) => second.push(r) })).resolves.toBeUndefined()
    expect(second).toHaveLength(1)
    expect(existsSync(join(fixture, "keep.txt"))).toBe(true)
  })

  it("a plain directory that was never a worktree still throws", async () => {
    const plain = join(root, "plain")
    mkdirSync(plain)
    await expect(manager.remove(plain, { onResidue: () => {} })).rejects.toThrow(/is not a git worktree/)
  })

  it("a clean removal reports no residue at all", async () => {
    const wt = join(root, "wt-clean")
    await manager.create(repo, "rove/clean", wt)
    const seen: WorktreeResidue[] = []
    await manager.remove(wt, { onResidue: (r) => seen.push(r) })
    expect(seen).toEqual([])
    expect(existsSync(wt)).toBe(false)
  })
})

describe("remove() when the worktree is nested inside its own repo", () => {
  function nestedUndeletableWorktree(name: string, branch: string): string {
    const wt = join(repo, ".rove", "worktrees", name)
    mkdirSync(join(repo, ".rove", "worktrees"), { recursive: true })
    execSync(`git worktree add -q ${JSON.stringify(wt)} -b ${branch}`, { cwd: repo, env: gitEnv })
    const fixture = join(wt, "fixture")
    mkdirSync(fixture, { recursive: true })
    writeFileSync(join(fixture, "keep.txt"), "x")
    chmodSync(fixture, 0o555)
    locked.push(fixture)
    return wt
  }

  it("reports the leftover directory instead of throwing", async () => {
    const wt = nestedUndeletableWorktree("wt-nested", "rove/nested")
    const seen: WorktreeResidue[] = []

    await expect(manager.remove(wt, { force: true, onResidue: (r) => seen.push(r) })).resolves.toBeUndefined()

    expect(seen).toHaveLength(1)
    expect(seen[0].path).toBe(wt)
    expect(registered(wt)).toBe(false)
    expect(existsSync(wt)).toBe(true)
  })

  it("a second call converges even where git unlinked the `.git` pointer", async () => {
    const wt = nestedUndeletableWorktree("wt-nested-retry", "rove/nested-retry")
    await manager.remove(wt, { force: true, onResidue: () => {} })
    rmSync(join(wt, ".git"), { force: true })

    const second: WorktreeResidue[] = []
    await expect(manager.remove(wt, { force: true, onResidue: (r) => second.push(r) })).resolves.toBeUndefined()
    expect(second).toHaveLength(1)
    expect(existsSync(join(wt, "fixture", "keep.txt"))).toBe(true)
  })

  it("prunes stale metadata when the directory itself is gone", async () => {
    const wt = join(repo, ".rove", "worktrees", "wt-vanished")
    mkdirSync(join(repo, ".rove", "worktrees"), { recursive: true })
    execSync(`git worktree add -q ${JSON.stringify(wt)} -b rove/vanished`, { cwd: repo, env: gitEnv })
    const adminDir = join(repo, ".git", "worktrees", "wt-vanished")
    expect(existsSync(adminDir)).toBe(true)

    rmSync(wt, { recursive: true, force: true })
    await manager.remove(wt)

    expect(existsSync(adminDir)).toBe(false)
    execSync(`git worktree add -q ${JSON.stringify(wt)} rove/vanished`, { cwd: repo, env: gitEnv })
    expect(existsSync(wt)).toBe(true)
  })
})

describe("remove() when the directory is already gone", () => {
  it("prunes the stale admin record using the repo the caller passed", async () => {
    const wt = join(managedRoot, "vanished")
    execSync(`git worktree add -q ${JSON.stringify(wt)} -b vanish`, { cwd: repo, env: gitEnv })
    rmSync(wt, { recursive: true, force: true })

    expect(
      execSync("git rev-parse --git-common-dir 2>&1 || true", {
        cwd: join(managedRoot),
        env: gitEnv,
        encoding: "utf8",
        shell: "/bin/sh",
      }),
    ).toContain("not a git repository")

    await manager.remove(wt, { repo })

    expect(registered(wt)).toBe(false)
    execSync("git branch -D vanish", { cwd: repo, env: gitEnv })
  })

  it("still deletes the branch the caller asked to drop", async () => {
    const wt = join(managedRoot, "vanished-br")
    execSync(`git worktree add -q ${JSON.stringify(wt)} -b vanish-br`, { cwd: repo, env: gitEnv })
    rmSync(wt, { recursive: true, force: true })

    await manager.remove(wt, { repo, deleteBranch: true, branch: "vanish-br", force: true })

    const branches = execSync("git branch --format='%(refname:short)'", { cwd: repo, env: gitEnv, encoding: "utf8" })
    expect(branches.split("\n")).not.toContain("vanish-br")
  })

  it("without deleteBranch the branch survives, as it does everywhere else", async () => {
    const wt = join(managedRoot, "vanished-keep")
    execSync(`git worktree add -q ${JSON.stringify(wt)} -b keep-br`, { cwd: repo, env: gitEnv })
    rmSync(wt, { recursive: true, force: true })

    await manager.remove(wt, { repo, branch: "keep-br" })

    const branches = execSync("git branch --format='%(refname:short)'", { cwd: repo, env: gitEnv, encoding: "utf8" })
    expect(branches.split("\n")).toContain("keep-br")
  })
})

describe("remove() when the worktree is on a detached HEAD", () => {
  it("falls back to the caller's branch name when HEAD cannot be read", async () => {
    const wt = join(managedRoot, "detached")
    execSync(`git worktree add -q ${JSON.stringify(wt)} -b detached-br`, { cwd: repo, env: gitEnv })
    execSync("git checkout -q --detach", { cwd: wt, env: gitEnv })
    expect(existsSync(wt)).toBe(true)
    expect(execSync("git rev-parse --abbrev-ref HEAD", { cwd: wt, env: gitEnv, encoding: "utf8" }).trim()).toBe("HEAD")

    await manager.remove(wt, { repo, deleteBranch: true, branch: "detached-br", force: true })

    const branches = execSync("git branch --format='%(refname:short)'", { cwd: repo, env: gitEnv, encoding: "utf8" })
    expect(branches.split("\n")).not.toContain("detached-br")
  })
})
