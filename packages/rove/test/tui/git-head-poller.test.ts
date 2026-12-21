import { execFileSync } from "node:child_process"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { spawnCapture } from "@sma1lboy/rove-core/lib/node/process/background-poll.ts"
import { afterEach, describe, expect, test } from "vitest"
import { NO_GIT_RECHECK_MS, resetGitHeadPoller, resolveBranchHead } from "../../src/tui/panes/sidebar/git-head"

afterEach(() => resetGitHeadPoller())

function makeRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), "rove-git-head-"))
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir })
  return dir
}

function countingSpawn(): { spawn: typeof spawnCapture; count: () => number } {
  let n = 0
  const spawn: typeof spawnCapture = (cmd, args, opts) => {
    n++
    return spawnCapture(cmd, args, opts)
  }
  return { spawn, count: () => n }
}

describe("resolveBranchHead fingerprint gate", () => {
  test("second resolve with an unchanged HEAD spawns nothing and returns the cached name", async () => {
    const repo = makeRepo()
    const { spawn, count } = countingSpawn()
    const signal = new AbortController().signal

    expect(await resolveBranchHead(repo, signal, spawn)).toBe("main")
    const afterFirst = count()
    expect(afterFirst).toBeGreaterThanOrEqual(1)

    expect(await resolveBranchHead(repo, signal, spawn)).toBe("main")
    expect(count()).toBe(afterFirst)
  })

  test("a checkout (HEAD rewrite) busts the gate and re-resolves", async () => {
    const repo = makeRepo()
    const { spawn, count } = countingSpawn()
    const signal = new AbortController().signal

    expect(await resolveBranchHead(repo, signal, spawn)).toBe("main")
    const afterFirst = count()

    execFileSync("git", ["checkout", "-q", "-b", "feature/longer-name"], { cwd: repo })

    expect(await resolveBranchHead(repo, signal, spawn)).toBe("feature/longer-name")
    expect(count()).toBeGreaterThan(afterFirst)
  })

  test("a folder that is not a git checkout is asked once a minute, not every tick", async () => {
    const folder = mkdtempSync(join(tmpdir(), "rove-git-head-plain-"))
    const { spawn, count } = countingSpawn()
    const signal = new AbortController().signal

    expect(await resolveBranchHead(folder, signal, spawn, 0)).toBe("")
    const afterFirst = count()
    expect(await resolveBranchHead(folder, signal, spawn, NO_GIT_RECHECK_MS - 1)).toBe("")
    expect(count()).toBe(afterFirst)

    execFileSync("git", ["init", "-q", "-b", "late"], { cwd: folder })
    expect(await resolveBranchHead(folder, signal, spawn, NO_GIT_RECHECK_MS)).toBe("late")
  })

  test("a linked worktree caches its branch like a plain checkout", async () => {
    const repo = makeRepo()
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "root"], {
      cwd: repo,
    })
    const worktree = join(mkdtempSync(join(tmpdir(), "rove-git-head-wt-")), "wt")
    execFileSync("git", ["worktree", "add", "-q", "-b", "side", worktree], { cwd: repo })
    const { spawn, count } = countingSpawn()
    const signal = new AbortController().signal

    expect(await resolveBranchHead(worktree, signal, spawn)).toBe("side")
    const afterFirst = count()
    expect(await resolveBranchHead(worktree, signal, spawn)).toBe("side")
    expect(count()).toBe(afterFirst)
  })

  test("resetGitHeadPoller clears the fingerprint cache", async () => {
    const repo = makeRepo()
    const { spawn, count } = countingSpawn()
    const signal = new AbortController().signal

    await resolveBranchHead(repo, signal, spawn)
    const afterFirst = count()
    resetGitHeadPoller()
    await resolveBranchHead(repo, signal, spawn)
    expect(count()).toBeGreaterThan(afterFirst)
  })
})
