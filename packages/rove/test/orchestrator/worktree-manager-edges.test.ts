import { execSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { isDirtyOutput, parseDirtyPaths } from "@sma1lboy/rove-core/orchestrator/dirty-paths.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"

let root: string
let repo: string
let manager: GitWorktreeManager
let managedRoot: string
let previousHome: string | undefined

const gitEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@t",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@t",
}

beforeAll(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "rove-wtm-edge-")))
  previousHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = root
  managedRoot = join(root, ".rove", "worktrees", "repo-0123456789ab")
  mkdirSync(managedRoot, { recursive: true })
  repo = join(root, "repo")
  mkdirSync(repo)
  execSync("git init -q -b main && git commit -q --allow-empty -m init", { cwd: repo, env: gitEnv })
  manager = new GitWorktreeManager()
})

afterAll(() => {
  if (previousHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = previousHome
  rmSync(root, { recursive: true, force: true })
})

describe("create() conflicts", () => {
  it("refuses a target dir that exists but is not a registered worktree", async () => {
    const stale = join(root, "stale-dir")
    mkdirSync(stale)
    writeFileSync(join(stale, "user-file.txt"), "precious")
    await expect(manager.create(repo, "rove/stale", stale)).rejects.toThrow(
      /exists but is not a registered git worktree/,
    )
    expect(() => execSync(`ls ${JSON.stringify(join(stale, "user-file.txt"))}`)).not.toThrow()
  })

  it("rejects relative paths outright", async () => {
    await expect(manager.create("relative/repo", "b", join(root, "x"))).rejects.toThrow(/absolute path/)
    await expect(manager.create(repo, "b", "relative/wt")).rejects.toThrow(/absolute path/)
  })
})

describe("while git is making another worktree", () => {
  const halfMade = () => {
    const admin = join(repo, ".git", "worktrees", "half")
    mkdirSync(admin, { recursive: true })
    writeFileSync(join(admin, "gitdir"), `${join(root, "half", ".git")}\n`)
    writeFileSync(join(admin, "commondir"), "")
    expect(() => execSync("git worktree list", { cwd: repo, stdio: "pipe" })).toThrow(/commondir/)
    return setTimeout(() => writeFileSync(join(admin, "commondir"), "../..\n"), 300)
  }
  afterEach(() => rmSync(join(repo, ".git", "worktrees", "half"), { recursive: true, force: true }))

  it("creates the session's worktree and its new branch", async () => {
    halfMade()
    const target = join(managedRoot, "beside-half")
    expect(await manager.create(repo, "rove/beside-half", target, "main")).toMatchObject({ branch: "rove/beside-half" })
  })

  it("lists the worktrees", async () => {
    halfMade()
    expect((await manager.listAll(repo)).map((w) => w.branch)).toContain("rove/beside-half")
  })
})

describe("remove() / currentBranch() edges", () => {
  it("remove() on a directory that is not a worktree surfaces the fact", async () => {
    const plain = join(root, "plain-dir")
    mkdirSync(plain)
    await expect(manager.remove(plain)).rejects.toThrow(/is not a git worktree/)
  })

  it("remove({force}) deletes a worktree whose upstream repo is gone", async () => {
    const owner = join(root, "doomed-repo")
    mkdirSync(owner)
    execSync("git init -q -b main && git commit -q --allow-empty -m init", { cwd: owner, env: gitEnv })
    const wt = join(managedRoot, "orphaned")
    await manager.create(owner, "rove/orphaned", wt)
    writeFileSync(join(wt, "output.txt"), "work")
    const marker = join(root, "orphan-teardown")
    mkdirSync(join(wt, ".rove"), { recursive: true })
    writeFileSync(join(wt, ".rove", "teardown.sh"), `pwd > ${JSON.stringify(marker)}\n`)
    rmSync(join(owner, ".git"), { recursive: true, force: true })

    await expect(manager.remove(wt, { force: true })).resolves.toBeUndefined()
    expect(existsSync(wt)).toBe(false)
    expect(readFileSync(marker, "utf8").trim()).toBe(wt)
  })

  it("remove() without force still refuses an orphaned worktree", async () => {
    const owner = join(root, "doomed-repo-2")
    mkdirSync(owner)
    execSync("git init -q -b main && git commit -q --allow-empty -m init", { cwd: owner, env: gitEnv })
    const wt = join(managedRoot, "orphaned-keep")
    await manager.create(owner, "rove/orphaned-keep", wt)
    const marker = join(root, "refused-orphaned-keep")
    mkdirSync(join(wt, ".rove"), { recursive: true })
    writeFileSync(join(wt, ".rove", "teardown.sh"), `touch ${JSON.stringify(marker)}\n`)
    rmSync(join(owner, ".git"), { recursive: true, force: true })

    await expect(manager.remove(wt)).rejects.toThrow(/is not a git worktree/)
    expect(existsSync(marker)).toBe(false)
    expect(existsSync(wt)).toBe(true)
  })

  it("remove({force}) refuses a sibling project sitting directly under the worktrees root", async () => {
    const sibling = join(root, ".rove", "worktrees", "my-other-project")
    mkdirSync(sibling, { recursive: true })
    writeFileSync(join(sibling, "important.txt"), "not rove's")

    await expect(manager.remove(sibling, { force: true })).rejects.toThrow(/not under a Rove worktrees root/)
    expect(existsSync(join(sibling, "important.txt"))).toBe(true)
  })

  it("remove({force}) refuses an orphaned directory outside the managed roots", async () => {
    const owner = join(root, "doomed-repo-3")
    mkdirSync(owner)
    execSync("git init -q -b main && git commit -q --allow-empty -m init", { cwd: owner, env: gitEnv })
    const wt = join(root, "outside-managed")
    await manager.create(owner, "rove/outside", wt)
    const marker = join(root, "refused-outside-managed")
    mkdirSync(join(wt, ".rove"), { recursive: true })
    writeFileSync(join(wt, ".rove", "teardown.sh"), `touch ${JSON.stringify(marker)}\n`)
    rmSync(join(owner, ".git"), { recursive: true, force: true })

    await expect(manager.remove(wt, { force: true })).rejects.toThrow(/not under a Rove worktrees root/)
    expect(existsSync(marker)).toBe(false)
    expect(existsSync(wt)).toBe(true)
  })

  it("remove() of an already-deleted worktree dir resolves quietly (best-effort prune)", async () => {
    const wt = join(root, "wt-gone")
    await manager.create(repo, "rove/gone", wt)
    rmSync(wt, { recursive: true, force: true })
    await expect(manager.remove(wt)).resolves.toBeUndefined()
  })

  it("currentBranch() rejects a detached-HEAD worktree explicitly", async () => {
    const wt = join(root, "wt-detached")
    await manager.create(repo, "rove/detach-me", wt)
    execSync("git checkout -q --detach", { cwd: wt, env: gitEnv })
    await expect(manager.currentBranch(wt)).rejects.toThrow(/detached-HEAD/)
  })
})

describe("renameBranch() convergence", () => {
  it("resolves when the recorded old name is stale but the branch already carries the new name", async () => {
    const wt = join(root, "wt-stale-rename")
    await manager.create(repo, "rename-old", wt)
    execSync("git branch -m rename-old rename-new", { cwd: wt, env: gitEnv })
    await expect(manager.renameBranch(wt, "rename-old", "rename-new")).resolves.toBeUndefined()
    expect(await manager.currentBranch(wt)).toBe("rename-new")
  })

  it("still fails when neither the old nor the new name exists", async () => {
    const wt = join(root, "wt-rename-missing")
    await manager.create(repo, "rename-anchor", wt)
    await expect(manager.renameBranch(wt, "no-such-old", "no-such-new")).rejects.toThrow(/branch -m/)
  })

  it("still fails on a collision with a different existing branch", async () => {
    const wt = join(root, "wt-rename-collide")
    await manager.create(repo, "rename-a", wt)
    execSync("git branch rename-b", { cwd: repo, env: gitEnv })
    await expect(manager.renameBranch(wt, "rename-a", "rename-b")).rejects.toThrow(/branch -m/)
    expect(await manager.currentBranch(wt)).toBe("rename-a")
  })
})

describe("remove({ deleteBranch }) — the branch actually lives or dies", () => {
  function branchExists(name: string): boolean {
    const out = execSync(`git branch --list ${JSON.stringify(name)}`, { cwd: repo, env: gitEnv, encoding: "utf8" })
    return out.trim().length > 0
  }

  it("deleteBranch: true removes the branch from the owning repo", async () => {
    const wt = join(root, "wt-branch-doomed")
    await manager.create(repo, "rove/doomed", wt)
    expect(branchExists("rove/doomed")).toBe(true)

    await manager.remove(wt, { deleteBranch: true })

    expect(branchExists("rove/doomed")).toBe(false)
  })

  it("without the opt-in the branch survives — git is the durable record", async () => {
    const wt = join(root, "wt-branch-kept")
    await manager.create(repo, "rove/kept", wt)

    await manager.remove(wt)

    expect(branchExists("rove/kept")).toBe(true)
  })

  it("an unmerged branch is refused by `-d` and force escalates to `-D`", async () => {
    const wt = join(root, "wt-branch-unmerged")
    await manager.create(repo, "rove/unmerged", wt)
    writeFileSync(join(wt, "work.txt"), "unmerged work")
    execSync("git add -A && git commit -q -m work", { cwd: wt, env: gitEnv })

    await manager.remove(wt, { deleteBranch: true })
    expect(branchExists("rove/unmerged")).toBe(true)

    const wt2 = join(root, "wt-branch-unmerged-2")
    await manager.create(repo, "rove/unmerged", wt2)
    await manager.remove(wt2, { force: true, deleteBranch: true })
    expect(branchExists("rove/unmerged")).toBe(false)
  })
})

describe("listBranchNames()", () => {
  it("never reports origin/HEAD as a branch named `origin` in a clone", async () => {
    const upstream = join(root, "names-upstream")
    mkdirSync(upstream)
    execSync("git init -q -b main && git commit -q --allow-empty -m init && git branch feat/x", {
      cwd: upstream,
      env: gitEnv,
    })
    const clone = join(root, "names-clone")
    execSync(`git clone -q "${upstream}" "${clone}"`, { env: gitEnv })

    expect([...(await manager.listBranchNames(clone))].sort()).toEqual(["feat/x", "main"])
  })
})

describe("dirtyPaths()", () => {
  it.each([
    ["space", " "],
    ["tab", "\t"],
  ])("keeps a %s-only filename dirty", async (label, filename) => {
    const wt = join(root, `wt-dirty-${label}`)
    await manager.create(repo, `rove/dirty-${label}`, wt)
    writeFileSync(join(wt, filename), "valuable uncommitted content")

    expect(await manager.dirtyPaths(wt)).toEqual([filename])
    expect(await manager.isDirty(wt)).toBe(true)
  })

  it.each(["", "\n", " ", "    \n", " \t \t \n\r\n"])("treats empty or blank status output %j as clean", (stdout) => {
    expect(parseDirtyPaths(stdout)).toEqual([])
    expect(isDirtyOutput(stdout)).toBe(false)
  })

  it("names quoted and renamed files as they are on disk, not git's escapes", async () => {
    const wt = join(root, "wt-dirty-names")
    await manager.create(repo, "rove/dirty-names", wt)
    writeFileSync(join(wt, "old.txt"), "x")
    execSync("git add -A && git commit -q -m old", { cwd: wt, env: gitEnv })
    execSync("git mv old.txt new.txt", { cwd: wt, env: gitEnv })
    writeFileSync(join(wt, "笔记.md"), "note")
    writeFileSync(join(wt, "a b.txt"), "space")

    expect((await manager.dirtyPaths(wt)).sort()).toEqual(["a b.txt", "new.txt", "笔记.md"])
  })
})
