import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { expect, it, vi } from "vitest"
import { FakeClient, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

const review = vi.hoisted(() => vi.fn())
vi.mock("@sma1lboy/rove-api/cli/api/handlers/task/handlers-verify.ts", () => ({
  handleVerify: review,
  handleOutcomes: vi.fn(),
}))

it("reviews against the destination, stops on BLOCK and rechecks before merging", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "rove-review-"))
  try {
    const git = (...args: string[]) =>
      execFileSync("git", ["-c", "user.email=test@rove.run", "-c", "user.name=Test", ...args], {
        cwd,
        encoding: "utf8",
      }).trim()
    git("init", "-q", "-b", "topic")
    git("commit", "--allow-empty", "-qm", "base")
    const client = new FakeClient({
      "task.get": () => ({ task: taskFixture({ worktreePath: cwd, branch: "topic" }) }),
      "task.landPreflight": () => ({ result: { branch: "topic", landedOn: "main", baseDir: cwd } }),
      "task.land": () => ({ result: { commit: "merged" } }),
    })
    const land = (...args: string[]) =>
      invokeVerb("land", ["--task-id", "t1", "--verify", ...args], { client, runtime: stubRuntime() })
    await land("--dry-run")
    expect(review).not.toHaveBeenCalled()
    review.mockResolvedValueOnce({ verdict: "BLOCK", summary: "bug", repairSent: true })
    await expect(land()).rejects.toMatchObject({ code: "VERIFY_BLOCKED", data: { verification: { repairSent: true } } })
    const flags = review.mock.calls[0]?.[0].args
    expect(flags.str("base")).toBe(git("rev-parse", "HEAD"))
    expect(flags.bool("repair")).toBe(true)
    expect(flags.bool("if-risky")).toBe(true)
    review.mockImplementationOnce(() => {
      git("commit", "--allow-empty", "-qm", "changed")
      return { verdict: "PASS" }
    })
    await expect(land()).rejects.toMatchObject({ code: "VERIFY_STALE" })
    expect(client.requestNames).not.toContain("task.land")
    review.mockResolvedValueOnce({ verdict: "SKIPPED" })
    await expect(land()).resolves.toMatchObject({ commit: "merged", verification: { verdict: "SKIPPED" } })
    writeFileSync(join(cwd, "dirty"), "work")
    await expect(land()).rejects.toMatchObject({ code: "VERIFY_WORKTREE_MISMATCH" })
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

it("keeps the worker recovery action when verified land refuses an uncommitted branch", async () => {
  const refusal = "EMPTY_BRANCH_DIRTY_WORKTREE"
  const client = new FakeClient({
    "task.get": () => ({ task: taskFixture() }),
    "task.landPreflight": () => ({ result: { refusal, branch: "topic", dirtyFiles: ["index.ts"] } }),
  })
  await expect(
    invokeVerb("land", ["--task-id", "t1", "--verify"], { client, runtime: stubRuntime() }),
  ).rejects.toMatchObject({
    code: refusal,
    data: {
      dirtyFiles: ["index.ts"],
      nextCommandArgs: ["api", "send", "--task-id", "t1", "--prompt", expect.stringContaining("topic")],
    },
  })
  expect(client.requestNames).toEqual(["task.get", "task.landPreflight"])
})
