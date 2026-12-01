import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ExecCtx } from "@sma1lboy/rove-core/orchestrator/worktree/exec-deps.ts"
import { type ListDeps, unreadableWorktreeNames } from "@sma1lboy/rove-core/orchestrator/worktree/manager-list.ts"
import { afterEach, beforeEach, expect, it } from "vitest"

let root: string
let repo: string
let adminRoot: string

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "rove-wt-unreadable-")))
  repo = join(root, "repo")
  adminRoot = join(repo, ".git", "worktrees")
  mkdirSync(adminRoot, { recursive: true })
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

function admin(name: string, worktreePath?: string): void {
  mkdirSync(join(adminRoot, name), { recursive: true })
  if (worktreePath) writeFileSync(join(adminRoot, name, "gitdir"), `${join(worktreePath, ".git")}\n`, "utf8")
}

function porcelain(...paths: string[]): string {
  return paths.map((p) => `worktree ${p}\nHEAD abc123\nbranch refs/heads/b\n`).join("\n")
}

function deps(listed: string): ListDeps {
  return {
    ctxFor: () => ({ dir: repo, remote: false }) as unknown as ExecCtx,
    async runGitStdout(_ctx, args) {
      if (args[0] === "rev-parse") return ".git\n"
      if (args[0] === "worktree") return listed
      throw new Error(`unexpected git ${args.join(" ")}`)
    },
    runGitStdoutAt: async () => "",
    isDirty: async () => false,
  }
}

const ctx = () => ({ dir: repo, remote: false }) as unknown as ExecCtx

it("reports an admin dir git omitted from its own porcelain list", async () => {
  admin("healthy", join(root, "healthy"))
  admin("broken")
  const names = await unreadableWorktreeNames(deps(porcelain(repo, join(root, "healthy"))), ctx())
  expect(names).toEqual(["broken"])
})

it("reports nothing when every admin dir is accounted for", async () => {
  admin("healthy", join(root, "healthy"))
  const names = await unreadableWorktreeNames(deps(porcelain(repo, join(root, "healthy"))), ctx())
  expect(names).toEqual([])
})

it("does not flag a de-duplicated admin name whose worktree IS listed", async () => {
  const other = join(root, "other", "healthy")
  admin("healthy", join(root, "healthy"))
  admin("healthy1", other)
  const names = await unreadableWorktreeNames(deps(porcelain(repo, join(root, "healthy"), other)), ctx())
  expect(names).toEqual([])
})

it("stays out of the way when it cannot enumerate at all", async () => {
  const bare = join(root, "bare")
  mkdirSync(bare, { recursive: true })
  const bareCtx = { dir: bare, remote: false } as unknown as ExecCtx
  await expect(unreadableWorktreeNames(deps(porcelain(bare)), bareCtx)).resolves.toEqual([])
  const remoteCtx = { dir: repo, remote: true } as unknown as ExecCtx
  await expect(unreadableWorktreeNames(deps(porcelain(repo)), remoteCtx)).resolves.toEqual([])
})
