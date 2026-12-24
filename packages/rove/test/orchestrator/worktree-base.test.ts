import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  isUnderManagedWorktreesRoot,
  managedWorktreeRootsFor,
  worktreePathFor,
  worktreeRootFor,
} from "@sma1lboy/rove-core/orchestrator/worktree/paths.ts"
import {
  PROJECT_SIBLING_BASE,
  getWorktreeBaseOverride,
  normalizeWorktreeBase,
  worktreeBaseKindOf,
} from "@sma1lboy/rove-core/state/repos/worktree-base.ts"
import { afterEach, beforeEach, describe, expect, test } from "vitest"

let tmpRoot: string
let home: string
let repo: string
let prevHome: string | undefined

function writeState(obj: Record<string, unknown>): void {
  const p = path.join(home, ".config", "rove", "state.json")
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, JSON.stringify(obj), "utf8")
}

beforeEach(() => {
  prevHome = process.env.ROVE_HOME_DIR
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "rove-wt-base-"))
  home = path.join(tmpRoot, "home")
  process.env.ROVE_HOME_DIR = home
  repo = path.join(tmpRoot, "repo")
  fs.mkdirSync(repo, { recursive: true })
})

afterEach(() => {
  if (prevHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = prevHome
  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  } catch {}
})

describe("normalizeWorktreeBase", () => {
  test("expands a leading ~ against the rove home", () => {
    expect(normalizeWorktreeBase("~")).toBe(home)
    expect(normalizeWorktreeBase("~/code/wt")).toBe(path.join(home, "code/wt"))
  })

  test("resolves a relative path against home; passes an absolute through", () => {
    expect(normalizeWorktreeBase("code/wt")).toBe(path.resolve(home, "code/wt"))
    const abs = path.join(tmpRoot, "elsewhere/worktrees")
    expect(normalizeWorktreeBase(abs)).toBe(abs)
    expect(normalizeWorktreeBase(`  ${abs}  `)).toBe(abs)
  })

  test("expands a leading $project_dir against the project root, collapsing ..", () => {
    expect(normalizeWorktreeBase("$project_dir", repo)).toBe(repo)
    expect(normalizeWorktreeBase("$project_dir/wt", repo)).toBe(path.join(repo, "wt"))
    expect(normalizeWorktreeBase("$project_dir/../wt", repo)).toBe(path.resolve(repo, "../wt"))
    expect(normalizeWorktreeBase("$project_dir/../", repo)).toBe(path.dirname(repo))
  })

  test("$project_dir without a project context falls back to null (default root)", () => {
    expect(normalizeWorktreeBase("$project_dir/../wt")).toBeNull()
  })
})

describe("worktreeBaseKindOf", () => {
  test("classifies the Settings presets", () => {
    expect(worktreeBaseKindOf("")).toBe("default")
    expect(worktreeBaseKindOf("   ")).toBe("default")
    expect(worktreeBaseKindOf(PROJECT_SIBLING_BASE)).toBe("nextToProject")
    expect(worktreeBaseKindOf("$project_dir/../")).toBe("nextToProject")
    expect(worktreeBaseKindOf("  $project_dir/..  ")).toBe("nextToProject")
    expect(worktreeBaseKindOf("~/code/wt")).toBe("custom")
    expect(worktreeBaseKindOf("$project_dir/../wt")).toBe("custom")
  })
})

describe("worktree paths honor the override", () => {
  test("unset override → default ~/.rove/worktrees root", () => {
    expect(getWorktreeBaseOverride()).toBeNull()
    const root = worktreeRootFor(repo)
    expect(root.startsWith(path.join(home, ".rove", "worktrees"))).toBe(true)
    const roots = managedWorktreeRootsFor(repo)
    expect(roots[0]).toBe(root)
    expect(roots).toContain(path.join(home, ".rove", "worktrees", path.basename(root)))
    expect(roots.filter((r) => r === root)).toHaveLength(1)
  })

  test("set override → worktrees re-rooted under it, per-repo subdir kept", () => {
    const base = path.join(tmpRoot, "custom-worktrees")
    writeState({ "worktree.basePath": base })

    expect(getWorktreeBaseOverride()).toBe(base)
    const root = worktreeRootFor(repo)
    expect(path.dirname(root)).toBe(base)
    expect(path.basename(root)).toMatch(/^repo-[0-9a-f]{12}$/)
  })

  test("$project_dir override → root resolved per project, per-repo subdir kept", () => {
    writeState({ "worktree.basePath": "$project_dir/../rove-wt" })

    const root = worktreeRootFor(repo)
    expect(path.dirname(root)).toBe(path.resolve(repo, "../rove-wt"))
    expect(path.basename(root)).toMatch(/^repo-[0-9a-f]{12}$/)

    const otherRepo = path.join(tmpRoot, "nested", "other")
    fs.mkdirSync(otherRepo, { recursive: true })
    expect(path.dirname(worktreeRootFor(otherRepo))).toBe(path.resolve(otherRepo, "../rove-wt"))

    const roots = managedWorktreeRootsFor(repo)
    expect(roots[0]).toBe(root)
    expect(roots).toContain(path.join(home, ".rove", "worktrees", path.basename(root)))
  })

  test("a $project_dir worktree is recognized as managed when the repo is known", () => {
    writeState({ "worktree.basePath": PROJECT_SIBLING_BASE })
    const sibRepo = path.join(tmpRoot, "code", "myproj")
    fs.mkdirSync(sibRepo, { recursive: true })

    const wt = worktreePathFor(sibRepo, "tapir")
    fs.mkdirSync(wt, { recursive: true })

    expect(wt.startsWith(path.join(home, ".rove", "worktrees"))).toBe(false)
    expect(isUnderManagedWorktreesRoot(wt, sibRepo)).toBe(true)

    const outside = path.join(tmpRoot, "elsewhere", "a", "b")
    fs.mkdirSync(outside, { recursive: true })
    expect(isUnderManagedWorktreesRoot(outside, sibRepo)).toBe(false)

    expect(isUnderManagedWorktreesRoot(path.dirname(wt), sibRepo)).toBe(false)
  })
})
