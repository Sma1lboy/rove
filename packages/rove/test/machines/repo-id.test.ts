import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { NO_ID_TTL_MS, computeRepoId, repoIdOf } from "@sma1lboy/rove-daemon/repo-id.ts"
import { afterAll, describe, expect, test, vi } from "vitest"

const scratch = mkdtempSync(join(tmpdir(), "rove-repo-id-"))
afterAll(() => rmSync(scratch, { recursive: true, force: true }))

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" }).trim()

function repo(name: string, origin?: string): string {
  const dir = join(scratch, name)
  mkdirSync(dir)
  git(dir, "init", "-q")
  git(dir, "commit", "-q", "--allow-empty", "-m", "root")
  if (origin) git(dir, "remote", "add", "origin", origin)
  return dir
}

describe("repo id", () => {
  test("a repo with an origin is its normalized remote, whatever the checkout's path", () => {
    expect(computeRepoId(repo("a", "git@github.com:Me/Rove.git"))).toBe("github.com/me/rove")
    expect(computeRepoId(repo("b", "https://github.com/me/rove"))).toBe("github.com/me/rove")
  })

  test("without an origin it is the root commit", () => {
    const dir = repo("local-only")
    expect(computeRepoId(dir)).toBe(`root:${git(dir, "rev-list", "--max-parents=0", "HEAD")}`)
  })

  test("a plain directory or a missing path has none", () => {
    const plain = join(scratch, "plain")
    mkdirSync(plain)
    expect(repoIdOf(plain)).toBeUndefined()
    expect(repoIdOf(join(scratch, "missing"))).toBeUndefined()
    expect(repoIdOf("")).toBeUndefined()
  })

  test("memoized per path: a remote added later does not change it until restart", () => {
    const dir = repo("later")
    const first = repoIdOf(dir)
    git(dir, "remote", "add", "origin", "git@github.com:me/later.git")
    expect(repoIdOf(dir)).toBe(first)
    expect(computeRepoId(dir)).toBe("github.com/me/later")
  })

  test("a folder that becomes a repo gets its id without a restart", async () => {
    const dir = join(scratch, "init-later")
    mkdirSync(dir)
    expect(repoIdOf(dir, 0)).toBeUndefined()
    git(dir, "init", "-q")
    git(dir, "commit", "-q", "--allow-empty", "-m", "root")
    expect(repoIdOf(dir, 1_000)).toBeUndefined()
    repoIdOf(dir, NO_ID_TTL_MS)
    await vi.waitFor(() => expect(repoIdOf(dir, NO_ID_TTL_MS)).toBe(computeRepoId(dir)))
  })

  test("a repo without an id is re-read off the request path as soon as it gains an origin", async () => {
    const dir = join(scratch, "no-origin-yet")
    mkdirSync(dir)
    git(dir, "init", "-q")
    expect(repoIdOf(dir, 0)).toBeUndefined()
    git(dir, "remote", "add", "origin", "git@github.com:me/gained.git")
    expect(repoIdOf(dir, 1_000)).toBeUndefined()
    await vi.waitFor(() => expect(repoIdOf(dir, 1_000)).toBe("github.com/me/gained"))
  })

  test("daemon boot reuses cached ids until the repo's origin changes", async () => {
    const main = repo("cached", "git@github.com:me/cached.git")
    const wt = join(scratch, "cached-wt")
    git(main, "worktree", "add", "-q", wt)
    const plain = join(scratch, "cached-plain")
    mkdirSync(plain)
    const cachePath = join(scratch, "repo-ids.json")
    const fresh = async () => {
      vi.resetModules()
      return await import("@sma1lboy/rove-daemon/repo-id.ts")
    }

    let mod = await fresh()
    await mod.warmRepoIds([main, wt, plain, main], cachePath)
    expect([mod.repoIdOf(main), mod.repoIdOf(wt), mod.repoIdOf(plain)]).toEqual([
      "github.com/me/cached",
      "github.com/me/cached",
      undefined,
    ])

    const cache = JSON.parse(readFileSync(cachePath, "utf8"))
    cache[main].id = "from-cache"
    cache[wt].id = "from-cache"
    writeFileSync(cachePath, JSON.stringify(cache))
    mod = await fresh()
    await mod.warmRepoIds([main, wt, plain], cachePath)
    expect([mod.repoIdOf(main), mod.repoIdOf(wt)]).toEqual(["from-cache", "from-cache"])

    git(main, "config", "branch.feature.remote", "origin")
    mod = await fresh()
    await mod.warmRepoIds([main, wt], cachePath)
    expect([mod.repoIdOf(main), mod.repoIdOf(wt)]).toEqual(["from-cache", "from-cache"])

    git(main, "remote", "set-url", "origin", "git@github.com:me/moved.git")
    mod = await fresh()
    await mod.warmRepoIds([main, wt], cachePath)
    expect([mod.repoIdOf(main), mod.repoIdOf(wt)]).toEqual(["github.com/me/moved", "github.com/me/moved"])
  })
})
