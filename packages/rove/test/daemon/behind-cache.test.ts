import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { driftCached, resetBehindCache } from "../../src/core/behind-cache.ts"

const AUTHOR = ["-c", "user.email=t@t", "-c", "user.name=t"]
let repo: string

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim()
}

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "rove-behind-"))
  git("init", "-q", "-b", "main", ".")
  writeFileSync(join(repo, "a.txt"), "a\n")
  git("add", "-A")
  git(...AUTHOR, "commit", "-qm", "init")
  git("checkout", "-q", "-b", "work")
  resetBehindCache()
})

afterEach(() => {
  rmSync(repo, { recursive: true, force: true })
  resetBehindCache()
})

function counter(value: number | null) {
  let calls = 0
  return {
    calls: () => calls,
    compute: async () => {
      calls++
      return value
    },
  }
}

describe("driftCached", () => {
  test("computes once, then serves the memo while both shas hold still", async () => {
    const c = counter(3)
    expect(await driftCached(repo, "main", c.compute)).toBe(3)
    expect(await driftCached(repo, "main", c.compute)).toBe(3)
    expect(await driftCached(repo, "main", c.compute)).toBe(3)
    expect(c.calls()).toBe(1)
  })

  test("recomputes when the BASE ref moves", async () => {
    const first = counter(0)
    expect(await driftCached(repo, "main", first.compute)).toBe(0)

    git("update-ref", "refs/heads/main", git(...AUTHOR, "commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", "advance"))

    const second = counter(1)
    expect(await driftCached(repo, "main", second.compute)).toBe(1)
    expect(second.calls()).toBe(1)
  })

  test("never memoises a failed compute", async () => {
    const failing = counter(null)
    expect(await driftCached(repo, "main", failing.compute)).toBeNull()
    expect(await driftCached(repo, "main", failing.compute)).toBeNull()
    expect(failing.calls()).toBe(2)
  })

  test("falls through every time when a sha will not read", async () => {
    const c = counter(7)
    expect(await driftCached(repo, "origin/nope", c.compute)).toBe(7)
    expect(await driftCached(repo, "origin/nope", c.compute)).toBe(7)
    expect(c.calls()).toBe(2)
  })
})
