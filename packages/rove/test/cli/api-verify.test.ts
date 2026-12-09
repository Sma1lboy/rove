import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import type { VerifyRiskProfile } from "@sma1lboy/rove-core/verify/types.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { FakeClient, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

let repo: string

const git = (...args: string[]): string =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: repo, encoding: "utf8" })

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "rove-verify-cli-"))
  git("init", "-q", "-b", "main")
  writeFileSync(join(repo, "README.md"), "hi\n")
  git("add", "README.md")
  git("commit", "-q", "-m", "init")
})

afterEach(() => {
  rmSync(repo, { recursive: true, force: true })
})

async function verify(...flags: string[]): Promise<Record<string, unknown>> {
  const client = new FakeClient({
    "task.get": () => ({ task: taskFixture({ worktreePath: repo, repo, baseRef: "main" }) }),
  })
  return (await invokeVerb("verify", ["--task-id", "t1", ...flags], { client, runtime: stubRuntime() })) as Record<
    string,
    unknown
  >
}

describe("rove api verify", () => {
  it("counts files the session created but never staged, and leaves the session's index alone", async () => {
    mkdirSync(join(repo, "src"))
    writeFileSync(join(repo, "src", "new.ts"), "export const a = 1\nexport const b = 2\n")
    writeFileSync(join(repo, "README.md"), "hi\nthere\n")

    const risk = (await verify("--risk-only")).risk as VerifyRiskProfile
    expect(risk.filesChanged).toBe(2)
    expect(risk.insertions).toBe(3)
    expect(git("status", "--porcelain")).toBe(" M README.md\n?? src/\n")
  })

  it("still skips a worktree with nothing changed", async () => {
    const out = await verify("--dry-run")
    expect(out.verdict).toBe("SKIPPED")
    expect(out.skippedReason).toBe("empty_diff")
  })
})
