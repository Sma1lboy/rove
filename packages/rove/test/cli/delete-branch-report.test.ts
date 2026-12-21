import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { reportBranchDeletion } from "@sma1lboy/rove-api/cli/api/review/delete-branch-report.ts"
import { afterAll, describe, expect, it } from "vitest"

const roots: string[] = []
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim()
}

function fixture(): { repo: string; remote: string } {
  const root = mkdtempSync(join(tmpdir(), "rove-branch-report-"))
  roots.push(root)
  const repo = join(root, "repo")
  const remote = join(root, "remote.git")
  execFileSync("git", ["init", "-q", "--bare", remote])
  execFileSync("git", ["init", "-q", "-b", "main", repo])
  git(repo, "config", "user.email", "t@example.com")
  git(repo, "config", "user.name", "Tester")
  git(repo, "commit", "-q", "--allow-empty", "-m", "init")
  git(repo, "remote", "add", "origin", remote)
  git(repo, "push", "-q", "-u", "origin", "main")
  return { repo, remote }
}

function branch(repo: string, name: string, opts: { push?: boolean; merge?: boolean } = {}): void {
  git(repo, "checkout", "-q", "-b", name)
  git(repo, "commit", "-q", "--allow-empty", "-m", `work on ${name}`)
  if (opts.push) git(repo, "push", "-q", "-u", "origin", name)
  git(repo, "checkout", "-q", "main")
  if (opts.merge) git(repo, "merge", "-q", "--no-ff", name, "-m", `merge ${name}`)
}

const localExists = (repo: string, name: string): boolean =>
  execFileSync("git", ["branch", "--list", name], { cwd: repo, encoding: "utf8" }).trim().length > 0

const remoteExists = (repo: string, remote: string, name: string): boolean =>
  execFileSync("git", ["ls-remote", "--heads", remote, name], { cwd: repo, encoding: "utf8" }).trim().length > 0

describe("reportBranchDeletion", () => {
  it("reports nothing at all when no branch flag was passed", async () => {
    const { repo } = fixture()
    branch(repo, "fix/untouched")
    expect(
      await reportBranchDeletion(repo, "fix/untouched", { deleteBranch: false, force: false, deleteRemote: false }),
    ).toBeUndefined()
    expect(localExists(repo, "fix/untouched")).toBe(true)
  })

  it("deletes a merged branch and says so, leaving the remote alone", async () => {
    const { repo, remote } = fixture()
    branch(repo, "fix/merged", { push: true, merge: true })
    const report = await reportBranchDeletion(repo, "fix/merged", {
      deleteBranch: true,
      force: false,
      deleteRemote: false,
    })
    expect(report).toEqual({ branch: "fix/merged", deleted: true })
    expect(localExists(repo, "fix/merged")).toBe(false)
    expect(remoteExists(repo, remote, "fix/merged")).toBe(true)
  })

  it("keeps an unmerged branch and hands back git's own reason", async () => {
    const { repo } = fixture()
    branch(repo, "fix/unmerged")
    const report = await reportBranchDeletion(repo, "fix/unmerged", {
      deleteBranch: true,
      force: false,
      deleteRemote: false,
    })
    expect(report?.deleted).toBe(false)
    expect(report?.keptReason).toMatch(/not fully merged/)
    expect(localExists(repo, "fix/unmerged")).toBe(true)
  })

  it("takes the unmerged branch under --force, the same escalation git offers", async () => {
    const { repo } = fixture()
    branch(repo, "fix/forced")
    const report = await reportBranchDeletion(repo, "fix/forced", {
      deleteBranch: true,
      force: true,
      deleteRemote: false,
    })
    expect(report).toEqual({ branch: "fix/forced", deleted: true })
    expect(localExists(repo, "fix/forced")).toBe(false)
  })

  it("deletes the remote branch when asked, and names which remote", async () => {
    const { repo, remote } = fixture()
    branch(repo, "fix/remote", { push: true, merge: true })
    const report = await reportBranchDeletion(repo, "fix/remote", {
      deleteBranch: true,
      force: false,
      deleteRemote: true,
    })
    expect(report).toEqual({
      branch: "fix/remote",
      deleted: true,
      remote: { name: "origin", deleted: true },
    })
    expect(remoteExists(repo, remote, "fix/remote")).toBe(false)
  })

  it("treats an already-absent remote branch as the end state that was asked for", async () => {
    const { repo } = fixture()
    branch(repo, "fix/never-pushed")
    const report = await reportBranchDeletion(repo, "fix/never-pushed", {
      deleteBranch: false,
      force: false,
      deleteRemote: true,
    })
    expect(report?.remote).toEqual({ name: "origin", deleted: true })
    expect(report?.deleted).toBe(false)
    expect(localExists(repo, "fix/never-pushed")).toBe(true)
  })
})

describe("a branch another task still holds", () => {
  it("is neither deleted locally nor pushed away on the remote", async () => {
    const { repo, remote } = fixture()
    branch(repo, "feature/shared", { push: true, merge: true })

    const report = await reportBranchDeletion(repo, "feature/shared", {
      deleteBranch: true,
      force: false,
      deleteRemote: true,
      heldBy: "owner",
    })

    expect(report).toMatchObject({ deleted: false, remote: { deleted: false } })
    expect(git(repo, "branch", "--list", "feature/shared")).toContain("feature/shared")
    expect(git(repo, "ls-remote", "--heads", remote, "feature/shared")).toContain("feature/shared")
  })
})
