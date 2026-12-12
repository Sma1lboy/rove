import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { expect, it } from "vitest"
import { FakeClient, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

it("profiles every worktree against its own base even when the primary is empty", async () => {
  const root = mkdtempSync(join(tmpdir(), "rove-verify-"))
  try {
    function repo(branch: string) {
      const cwd = mkdtempSync(join(root, "repo-"))
      const git = (...args: string[]) =>
        execFileSync("git", ["-c", "user.email=test@rove.run", "-c", "user.name=Test", ...args], {
          cwd,
          encoding: "utf8",
        }).trim()
      git("init", "-q", "-b", branch)
      git("commit", "--allow-empty", "-qm", "base")
      return { repo: cwd, name: branch, branch, worktreePath: cwd, baseRef: branch }
    }
    const primary = repo("main")
    const extra = repo("trunk")
    writeFileSync(join(extra.repo, "notes.md"), "one change")
    execFileSync("git", ["add", "notes.md"], { cwd: extra.repo })
    const client = new FakeClient({ "task.get": () => ({ task: taskFixture({ ...primary, extraRepos: [extra] }) }) })
    const run = (...args: string[]) =>
      invokeVerb("verify", ["--task-id", "t1", "--base", "main", ...args], { client, runtime: stubRuntime() })
    await expect(run("--risk-only")).resolves.toMatchObject({
      repos: [
        { baseRef: "main", risk: { filesChanged: 0 } },
        { name: "trunk", baseRef: "trunk", risk: { filesChanged: 1 } },
      ],
    })
    await expect(run("--if-risky", "--dry-run")).resolves.toMatchObject({
      verdict: "SKIPPED",
      repos: [{ skippedReason: "empty_diff" }, { skippedReason: "low_risk" }],
    })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
