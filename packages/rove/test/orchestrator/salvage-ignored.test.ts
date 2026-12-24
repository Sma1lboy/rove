import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { defaultCloneDeps } from "@sma1lboy/rove-core/orchestrator/worktree/clone-ignored.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import { parseDuKb, parseIgnoredPaths } from "@sma1lboy/rove-core/orchestrator/worktree/salvage-ignored.ts"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

let tmpRoot: string
let repo: string

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" })
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`)
  return r.stdout
}

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "rove-salvage-ig-"))
  repo = path.join(tmpRoot, "repo")
  fs.mkdirSync(repo)
  git(repo, "init", "-q", ".")
  git(repo, "config", "user.email", "test@example.com")
  git(repo, "config", "user.name", "Test")
  fs.writeFileSync(path.join(repo, "tracked.txt"), "committed\n")
  fs.writeFileSync(path.join(repo, ".gitignore"), "node_modules/\nHANDOFF.md\n.scratch/\n.env\n*.log\n")
  git(repo, "add", "-A")
  git(repo, "commit", "-qm", "init")
})

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true })
})

test("force-removal salvages gitignored work but leaves a bulk ignored tree out", async () => {
  const wt = path.join(tmpRoot, "feature")
  git(repo, "worktree", "add", "-q", wt, "-b", "feature")

  fs.appendFileSync(path.join(wt, "tracked.txt"), "uncommitted edit\n")
  fs.writeFileSync(path.join(wt, "never-added.txt"), "brand new file\n")

  fs.writeFileSync(path.join(wt, "HANDOFF.md"), "the handoff nobody committed\n")
  fs.mkdirSync(path.join(wt, ".scratch", "feat"), { recursive: true })
  fs.writeFileSync(path.join(wt, ".scratch", "feat", "plan.md"), "the plan\n")
  fs.writeFileSync(path.join(wt, ".env"), "TOKEN=secret\n")

  fs.mkdirSync(path.join(wt, "node_modules", "pkg"), { recursive: true })
  fs.writeFileSync(path.join(wt, "node_modules", "pkg", "bundle.js"), Buffer.alloc(70 * 1024 * 1024))

  let salvaged: { ref: string; commit: string } | null = null
  await new GitWorktreeManager().remove(wt, {
    force: true,
    onSalvage: (record) => {
      salvaged = record
    },
  })

  expect(fs.existsSync(wt)).toBe(false)
  const ref = (salvaged as unknown as { ref: string } | null)?.ref
  expect(ref).toBeTruthy()

  const show = (p: string) => git(repo, "show", `${ref}:${p}`)
  expect(show("HANDOFF.md")).toBe("the handoff nobody committed\n")
  expect(show(".scratch/feat/plan.md")).toBe("the plan\n")
  expect(show(".env")).toBe("TOKEN=secret\n")
  expect(show("never-added.txt")).toBe("brand new file\n")
  expect(show("tracked.txt")).toContain("uncommitted edit")

  const files = git(repo, "ls-tree", "-r", "--name-only", ref as string).split("\n")
  expect(files).not.toContain("node_modules/pkg/bundle.js")
  expect(files.some((f) => f.startsWith("node_modules/"))).toBe(false)
})

test("parseIgnoredPaths reads only the ignored entries of a NUL-separated status", () => {
  const raw = " M tracked.txt\0?? new.txt\0!! .env\0!! .scratch/\0!! sp ace/\0!! node_modules/\0"
  expect(parseIgnoredPaths(raw)).toEqual([".env", ".scratch/", "sp ace/", "node_modules/"])
})

test("parseDuKb keeps paths that contain spaces intact", () => {
  const sizes = parseDuKb("4\tHANDOFF.md\n1403144\tnode_modules/\n8\tsp ace/\n")
  expect(sizes.get("HANDOFF.md")).toBe(4)
  expect(sizes.get("node_modules/")).toBe(1403144)
  expect(sizes.get("sp ace/")).toBe(8)
})

test("an ignored-only worktree is refused without force, and force salvages the work", async () => {
  const wt = path.join(tmpRoot, "ignored-only")
  git(repo, "worktree", "add", "-q", wt, "-b", "ignored-only")

  fs.writeFileSync(path.join(wt, "HANDOFF.md"), "a whole session of reasoning\n")
  fs.mkdirSync(path.join(wt, ".scratch"), { recursive: true })
  fs.writeFileSync(path.join(wt, ".scratch", "notes.md"), "design notes\n")

  expect(git(wt, "status", "--porcelain")).toBe("")

  const manager = new GitWorktreeManager()
  await expect(manager.remove(wt)).rejects.toThrow(/gitignored work/)
  expect(fs.existsSync(path.join(wt, "HANDOFF.md"))).toBe(true)
  expect(fs.existsSync(path.join(wt, ".scratch", "notes.md"))).toBe(true)

  let salvaged: { ref: string } | null = null
  await manager.remove(wt, {
    force: true,
    onSalvage: (record) => {
      salvaged = record
    },
  })

  expect(fs.existsSync(wt)).toBe(false)
  const ref = (salvaged as unknown as { ref: string } | null)?.ref
  expect(ref).toBeTruthy()
  expect(git(repo, "show", `${ref}:HANDOFF.md`)).toBe("a whole session of reasoning\n")
  expect(git(repo, "show", `${ref}:.scratch/notes.md`)).toBe("design notes\n")
})

test("an ignored tree over the size budget still deletes with no force", async () => {
  const wt = path.join(tmpRoot, "bulk-only")
  git(repo, "worktree", "add", "-q", wt, "-b", "bulk-only")
  fs.mkdirSync(path.join(wt, "node_modules", "pkg"), { recursive: true })
  fs.writeFileSync(path.join(wt, "node_modules", "pkg", "bundle.js"), Buffer.alloc(70 * 1024 * 1024))

  expect(git(wt, "status", "--porcelain")).toBe("")
  await new GitWorktreeManager().remove(wt)
  expect(fs.existsSync(wt)).toBe(false)
})

test("an ignored file named like a flag does not disarm the ignored-work gate", async () => {
  const wt = path.join(tmpRoot, "dash-named")
  git(repo, "worktree", "add", "-q", wt, "-b", "dash-named")
  fs.writeFileSync(path.join(wt, "HANDOFF.md"), "a whole session of reasoning\n")
  fs.writeFileSync(path.join(wt, "-weird.log"), "innocuous\n")

  expect(git(wt, "status", "--porcelain")).toBe("")

  const ignored = await new GitWorktreeManager().ignoredWork(wt)
  expect(ignored).toContain("HANDOFF.md")
  expect(ignored).toContain("-weird.log")

  await expect(new GitWorktreeManager().remove(wt)).rejects.toThrow(/gitignored work/)
  expect(fs.existsSync(path.join(wt, "HANDOFF.md"))).toBe(true)
})

const BIG = "x".repeat(70 * 1024 * 1024)
const PLATFORMS = ["darwin", "linux"] as const

test.each<[string, Record<string, string>, { darwin: number; linux: number }]>([
  ["nothing ignored", {}, { darwin: 0, linux: 0 }],
  [
    "only installed dependencies",
    { "node_modules/a/i.js": BIG, "pkg/node_modules/b/i.js": BIG },
    { darwin: 0, linux: 0 },
  ],
  [
    "small dependencies, which only macOS counts as regenerable",
    { "node_modules/a/i.js": BIG, "pkg/node_modules/b/i.js": "x" },
    { darwin: 0, linux: 1 },
  ],
  ["notes beside dependencies", { "node_modules/a/i.js": BIG, "HANDOFF.md": "notes" }, { darwin: 1, linux: 1 }],
  ["an ignored folder", { ".scratch/plan.md": "x" }, { darwin: 1, linux: 1 }],
  ["a loose log in a folder with nothing tracked", { "out/a.log": "x" }, { darwin: 1, linux: 1 }],
  ["dependencies in a folder with nothing tracked", { "loose/node_modules/a/i.js": BIG }, { darwin: 1, linux: 1 }],
  ["a name git quotes", { "node_modules/a/i.js": BIG, "笔 记.log": "x" }, { darwin: 1, linux: 1 }],
])("the single status reaches the same verdict as the two it replaced: %s", async (_name, files, fullScans) => {
  fs.mkdirSync(path.join(repo, "pkg"))
  fs.writeFileSync(path.join(repo, "pkg", "index.ts"), "x")
  git(repo, "add", "-A")
  git(repo, "commit", "-qm", "pkg")
  const wt = path.join(tmpRoot, "wt")
  git(repo, "worktree", "add", "-q", wt, "-b", "wt")
  for (const [file, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(wt, file)), { recursive: true })
    fs.writeFileSync(path.join(wt, file), body)
  }
  const managers = PLATFORMS.map((platform) => ({
    platform,
    manager: new GitWorktreeManager(undefined, (exec) => ({ ...defaultCloneDeps(exec), platform })),
  }))
  for (const { platform, manager } of managers) {
    const full = vi.spyOn(manager, "ignoredWork")
    const found = await manager.pendingWork(wt)
    expect(full, platform).toHaveBeenCalledTimes(fullScans[platform])
    expect(found, platform).toEqual({ dirty: [], ignored: await manager.ignoredWork(wt) })
  }

  fs.writeFileSync(path.join(wt, "new file.ts"), "x")
  for (const { manager } of managers) {
    expect(await manager.pendingWork(wt)).toEqual({ dirty: await manager.dirtyPaths(wt), ignored: [] })
  }
})

test("a check that breaks after the first status refuses instead of clearing the worktree", async () => {
  const wt = path.join(tmpRoot, "wt")
  git(repo, "worktree", "add", "-q", wt, "-b", "wt")
  fs.writeFileSync(path.join(wt, "HANDOFF.md"), "notes")
  const manager = new GitWorktreeManager()
  vi.spyOn(manager, "ignoredWork").mockRejectedValue(new Error("boom"))
  await expect(manager.remove(wt)).rejects.toThrow()
  expect(fs.existsSync(path.join(wt, "HANDOFF.md"))).toBe(true)
})
