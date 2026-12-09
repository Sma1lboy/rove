import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { GIT_COMMAND_FAILED_CODE, LandConflictError } from "@sma1lboy/rove-core/orchestrator/errors.ts"
import { landTask } from "@sma1lboy/rove-core/orchestrator/land.ts"
import type { WorktreeExecDeps } from "@sma1lboy/rove-core/orchestrator/worktree/exec-deps.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { afterEach, beforeEach, describe, expect, test } from "vitest"

const GIT_SPAWN_HEAVY_TIMEOUT_MS = 30_000

let tmpRoot: string
let repo: string

function git(args: string[], cwd = repo): { stdout: string; status: number | null } {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" })
  return { stdout: r.stdout, status: r.status }
}

function gitOk(args: string[], cwd = repo): void {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" })
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr || r.stdout}`)
}

function task(branch: string): Task {
  const now = new Date().toISOString()
  return {
    id: toTaskId("t-land-fail"),
    title: "t",
    repo,
    branch,
    worktreePath: "",
    status: "backlog",
    kind: "task",
    createdAt: now,
    updatedAt: now,
  }
}

function branchAheadOfMovedMain(): void {
  gitOk(["checkout", "-b", "feat"])
  fs.writeFileSync(path.join(repo, "g.txt"), "feature\n")
  gitOk(["add", "-A"])
  gitOk(["commit", "-m", "feat"])
  gitOk(["checkout", "main"])
  fs.appendFileSync(path.join(repo, "f.txt"), "main moved\n")
  gitOk(["add", "-A"])
  gitOk(["commit", "-m", "main2"])
}

function breakCommitting(): void {
  const signer = path.join(tmpRoot, "no-gpg")
  fs.writeFileSync(signer, '#!/bin/sh\necho "no secret key for $*" >&2\nexit 2\n', { mode: 0o755 })
  gitOk(["config", "gpg.program", signer])
  gitOk(["config", "commit.gpgsign", "true"])
  gitOk(["config", "user.signingkey", "DEADBEEFNOTAKEY"])
}

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "rove-land-fail-"))
  repo = path.join(tmpRoot, "repo")
  fs.mkdirSync(repo)
  gitOk(["init", "-b", "main"])
  gitOk(["config", "user.email", "t@t.t"])
  gitOk(["config", "user.name", "t"])
  fs.writeFileSync(path.join(repo, "f.txt"), "base\n")
  gitOk(["add", "-A"])
  gitOk(["commit", "-m", "base"])
})

afterEach(() => {
  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  } catch {}
})

describe("a git commit that fails mid-land", { timeout: GIT_SPAWN_HEAVY_TIMEOUT_MS }, () => {
  test("squash surfaces git's own error and does NOT reset the staged merge away", async () => {
    branchAheadOfMovedMain()
    breakCommitting()

    const err = await landTask(task("feat"), { strategy: "squash" }).then(
      () => null,
      (e: unknown) => e as Error,
    )

    expect(err?.message).toContain(GIT_COMMAND_FAILED_CODE)
    expect(err?.message).toContain("DEADBEEFNOTAKEY")
    expect(err?.message).not.toContain("already merged or empty")
    expect(git(["status", "--porcelain"]).stdout).toContain("g.txt")
    expect(fs.existsSync(path.join(repo, "g.txt"))).toBe(true)
  })

  test("merge reports a commit-time failure as itself, never as a phantom conflict", async () => {
    branchAheadOfMovedMain()
    breakCommitting()

    const err = await landTask(task("feat"), { strategy: "merge" }).then(
      () => null,
      (e: unknown) => e as Error,
    )

    expect(err).not.toBeInstanceOf(LandConflictError)
    expect(err?.message).toContain(GIT_COMMAND_FAILED_CODE)
    expect(err?.message).toContain("DEADBEEFNOTAKEY")
    expect(git(["status", "--porcelain"]).stdout.trim()).toBe("")
    expect(fs.existsSync(path.join(repo, ".git", "MERGE_HEAD"))).toBe(false)
  })

  test("a REAL conflict is still a LandConflictError with its file list", async () => {
    gitOk(["checkout", "-b", "feat"])
    fs.writeFileSync(path.join(repo, "f.txt"), "theirs\n")
    gitOk(["add", "-A"])
    gitOk(["commit", "-m", "feat edits f"])
    gitOk(["checkout", "main"])
    fs.writeFileSync(path.join(repo, "f.txt"), "ours\n")
    gitOk(["add", "-A"])
    gitOk(["commit", "-m", "main edits f"])

    const err = await landTask(task("feat"), { strategy: "merge" }).then(
      () => null,
      (e: unknown) => e as Error,
    )

    expect(err).toBeInstanceOf(LandConflictError)
    expect(err?.message).toContain("f.txt")
  })

  test("a squash that genuinely staged nothing keeps the old message and the reset", async () => {
    const calls: string[][] = []
    const exec = {
      isRemote: false,
      async run(argv: readonly string[]) {
        const args = argv.slice(1)
        calls.push([...args])
        const joined = args.join(" ")
        if (joined.startsWith("symbolic-ref --short")) return ok("main")
        if (joined.startsWith("status --porcelain")) return ok("")
        if (joined.startsWith("rev-list --count")) return ok("1")
        if (joined.startsWith("merge --squash")) return ok("")
        if (joined.startsWith("commit ")) return fail("nothing to commit, working tree clean")
        if (joined === "diff --cached --quiet") return ok("")
        return ok("")
      },
    } as unknown as ExecHost
    const deps: WorktreeExecDeps = {
      execForRepo: () => exec,
      execForPath: () => exec,
      remoteBasePath: () => null,
    }

    await expect(landTask(task("feat"), { strategy: "squash" }, deps)).rejects.toThrow(/already merged or empty/)
    expect(calls.some((c) => c[0] === "reset" && c[1] === "--hard")).toBe(true)
  })
})

function ok(stdout: string) {
  return { stdout, stderr: "", exitCode: 0 }
}

function fail(stderr: string) {
  return { stdout: "", stderr, exitCode: 1 }
}
