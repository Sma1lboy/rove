import { execSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { cloneManaged, cloneRepo } from "@sma1lboy/rove-core/worktree/clone.ts"
import { afterAll, beforeAll, describe, expect, test } from "vitest"

let root: string
let origin: string

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "rove-clone-run-"))
  origin = join(root, "origin")
  mkdirSync(origin)
  execSync("git init -q -b main && git commit -q --allow-empty -m init", {
    cwd: origin,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@t",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@t",
    },
  })
})

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

describe("cloneRepo", () => {
  test("clones a real repo and resolves ok with the target path", async () => {
    const target = join(root, "clone-ok")
    const progress: string[] = []
    const result = await cloneRepo(origin, target, (line) => progress.push(line))
    expect(result).toEqual({ ok: true, path: target })
    expect(existsSync(join(target, ".git"))).toBe(true)
  })

  test("a failing clone resolves ok:false with git's last stderr line — never throws", async () => {
    const target = join(root, "clone-fail")
    const result = await cloneRepo(join(root, "no-such-source"), target)
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/\S/) })
    expect(existsSync(target)).toBe(false)
  })
})

describe("cloneManaged", () => {
  test("the folder appears only once the clone is whole; a failed or stopped one leaves nothing behind", async () => {
    const dir = join(root, "managed", "repo")
    expect(await cloneManaged(join(root, "no-such-source"), dir)).toMatchObject({ ok: false })
    const stop = new AbortController()
    stop.abort()
    expect(await cloneManaged(origin, dir, undefined, stop.signal)).toMatchObject({ ok: false })
    expect(readdirSync(join(root, "managed"))).toEqual([])
    expect(await cloneManaged(origin, dir)).toEqual({ ok: true, path: dir })
    expect(readdirSync(join(root, "managed"))).toEqual(["repo"])
  })
})
