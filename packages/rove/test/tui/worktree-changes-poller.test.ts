import { execFileSync } from "node:child_process"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, test, vi } from "vitest"
import {
  MIN_POLL_INTERVAL_MS,
  POLL_TIMEOUT_MS,
  SLOW_REPO_RETRY_MS,
  nextAllowedAt,
  pollWorktreeChanges,
  resetWorktreeChangesPoller,
  worktreeChanges,
} from "../../src/tui/panes/sidebar/worktree-changes-poller"

afterEach(() => resetWorktreeChangesPoller())

describe("nextAllowedAt", () => {
  test("fast repos keep the tick cadence (floor = MIN_POLL_INTERVAL_MS)", () => {
    expect(nextAllowedAt(10_000, 10_050, false)).toBe(10_050 + MIN_POLL_INTERVAL_MS)
  })

  test("slow-but-finishing repos self-thin at 5× their own duration", () => {
    expect(nextAllowedAt(10_000, 13_000, false)).toBe(13_000 + 15_000)
  })

  test("timed-out repos back off hard from the START time", () => {
    expect(nextAllowedAt(10_000, 10_000 + POLL_TIMEOUT_MS, true)).toBe(10_000 + SLOW_REPO_RETRY_MS)
  })
})

describe("pollWorktreeChanges end-to-end", () => {
  function makeRepo(): string {
    const dir = mkdtempSync(join(tmpdir(), "rove-poller-"))
    execFileSync("git", ["init", "-q"], { cwd: dir })
    return dir
  }

  test("async poll reports untracked files without blocking the caller", async () => {
    const repo = makeRepo()
    writeFileSync(join(repo, "a.txt"), "hello")
    writeFileSync(join(repo, "b.txt"), "world")
    expect(worktreeChanges(repo)).toBeNull()
    pollWorktreeChanges(repo)
    await vi.waitFor(() => expect(worktreeChanges(repo)).toEqual({ added: 2, deleted: 0 }), { timeout: 3_000 })
  })

  test("a failing path reads unknown, never a fabricated clean", async () => {
    const missing = join(tmpdir(), "rove-poller-definitely-missing")
    pollWorktreeChanges(missing)
    await new Promise((r) => setTimeout(r, 150))
    expect(worktreeChanges(missing)).toBeNull()
  })

  test("empty path is a no-op and reads unknown", () => {
    pollWorktreeChanges("")
    expect(worktreeChanges("")).toBeNull()
  })
})
