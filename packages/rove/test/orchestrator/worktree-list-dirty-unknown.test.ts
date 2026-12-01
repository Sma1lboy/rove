import path from "node:path"
import { listAllAdoptable, listManaged } from "@sma1lboy/rove-core/orchestrator/worktree/manager-list.ts"
import { managedWorktreeRootsFor } from "@sma1lboy/rove-core/orchestrator/worktree/paths.ts"
import { describe, expect, it } from "vitest"

const REPO = "/repo"

function porcelain(okPath: string, badPath: string): string {
  return [
    `worktree ${REPO}`,
    "HEAD 1111111111111111111111111111111111111111",
    "branch refs/heads/main",
    "",
    `worktree ${okPath}`,
    "HEAD 2222222222222222222222222222222222222222",
    "branch refs/heads/ok",
    "",
    `worktree ${badPath}`,
    "HEAD 3333333333333333333333333333333333333333",
    "branch refs/heads/bad",
    "",
  ].join("\n")
}

function deps(okPath: string, badPath: string) {
  return {
    ctxFor: () => ({ exec: { isRemote: false } as never, dir: REPO, remote: false }),
    runGitStdout: async () => porcelain(okPath, badPath),
    runGitStdoutAt: async () => "1700000000",
    isDirty: async (worktreePath: string) => {
      if (worktreePath === badPath) throw new Error("fatal: error opening '.git': Permission denied")
      return true
    },
  }
}

describe("a rejected isDirty probe", () => {
  const managedRoot = managedWorktreeRootsFor(REPO)[0] ?? ""
  const okPath = path.join(managedRoot, "ok")
  const badPath = path.join(managedRoot, "bad")

  it("lists managed worktrees with dirty: null, and keeps every other row", async () => {
    const rows = await listManaged(deps(okPath, badPath), REPO)
    const byBranch = new Map(rows.map((row) => [row.branch, row]))
    expect(byBranch.get("ok")?.dirty).toBe(true)
    expect(byBranch.get("bad")?.dirty).toBeNull()
    expect(byBranch.get("bad")?.dirty).not.toBe(false)
  })

  it("lists adoptable worktrees with dirty: null, and keeps every other row", async () => {
    const rows = await listAllAdoptable(deps(okPath, badPath), REPO)
    const byBranch = new Map(rows.map((row) => [row.branch, row]))
    expect(byBranch.get("ok")?.dirty).toBe(true)
    expect(byBranch.get("bad")?.dirty).toBeNull()
    expect(byBranch.get("bad")?.dirty).not.toBe(false)
  })
})
