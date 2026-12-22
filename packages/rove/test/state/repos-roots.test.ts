import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  addSavedRepo,
  getRemoteRepos,
  inspectRepo,
  normalizeSavedRepos,
  remoteRepoKey,
  resolveMainRepoRoot,
  resolveRepoRoot,
  statePath,
  storedRepos,
} from "@sma1lboy/rove-core/state/repos/repos.ts"
import { afterEach, beforeEach, describe, expect, test } from "vitest"

let tmpHome: string
let originalHome: string | undefined
const tempDirs: string[] = []

function tempDir(prefix: string): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(d)
  return d
}

function initRepo(dir: string): void {
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" }
  const run = (args: string[]) => {
    const r = spawnSync("git", args, { cwd: dir, env, encoding: "utf8" })
    if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`)
  }
  run(["init", "-b", "main"])
  run(["-c", "user.email=t@t", "-c", "user.name=t", "commit", "--allow-empty", "-m", "init"])
}

beforeEach(() => {
  tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "rove-roots-home-"))
  tempDirs.push(tmpHome)
  originalHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = tmpHome
})

afterEach(() => {
  if (originalHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = originalHome
  for (const d of tempDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

describe("resolveRepoRoot", () => {
  test("resolves a monorepo subdirectory to the git toplevel", () => {
    const repo = tempDir("rove-root-repo-")
    initRepo(repo)
    const sub = path.join(repo, "packages", "rove")
    fs.mkdirSync(sub, { recursive: true })
    expect(fs.realpathSync(resolveRepoRoot(sub))).toBe(fs.realpathSync(repo))
  })

  test("returns the input path when it already IS the toplevel (no realpath rewrite)", () => {
    const repo = tempDir("rove-root-top-")
    initRepo(repo)
    expect(resolveRepoRoot(repo)).toBe(repo)
  })
})

describe("resolveMainRepoRoot", () => {
  test("resolves a linked worktree to the PRIMARY checkout, not the worktree", () => {
    const repo = tempDir("rove-main-repo-")
    initRepo(repo)
    const wt = path.join(tempDir("rove-main-wt-"), "wt1")
    const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" }
    const r = spawnSync("git", ["worktree", "add", wt, "-b", "feature-x"], { cwd: repo, env, encoding: "utf8" })
    expect(r.status).toBe(0)
    expect(fs.realpathSync(resolveMainRepoRoot(wt))).toBe(fs.realpathSync(repo))
    expect(fs.realpathSync(resolveRepoRoot(wt))).toBe(fs.realpathSync(wt))
  })

  test("falls back to resolveRepoRoot outside a git repo, and passes ssh:// through", () => {
    const plain = tempDir("rove-main-plain-")
    expect(resolveMainRepoRoot(plain)).toBe(plain)
    expect(resolveMainRepoRoot("ssh://jc@box")).toBe("ssh://jc@box")
  })
})

describe("inspectRepo", () => {
  test("answers a linked worktree's primary checkout and that it is usable, in one call", async () => {
    const repo = tempDir("rove-inspect-repo-")
    initRepo(repo)
    const wt = path.join(tempDir("rove-inspect-wt-"), "wt1")
    const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" }
    expect(spawnSync("git", ["worktree", "add", wt, "-b", "feature-y"], { cwd: repo, env }).status).toBe(0)
    const seen = await inspectRepo(wt)
    expect(seen.usable).toBe(true)
    expect(fs.realpathSync(seen.root)).toBe(fs.realpathSync(repo))
  })

  test("reports a directory outside git as unusable and keeps its path", async () => {
    const plain = tempDir("rove-inspect-plain-")
    expect(await inspectRepo(plain)).toEqual({ root: plain, usable: false })
  })
})

describe("normalizeSavedRepos", () => {
  test("rewrites subdir entries to their toplevel and de-dupes collapsed duplicates", () => {
    const repo = tempDir("rove-norm-repo-")
    initRepo(repo)
    const subA = path.join(repo, "packages", "a")
    const subB = path.join(repo, "packages", "b")
    fs.mkdirSync(subA, { recursive: true })
    fs.mkdirSync(subB, { recursive: true })
    fs.mkdirSync(path.dirname(statePath()), { recursive: true })
    fs.writeFileSync(statePath(), JSON.stringify({ savedRepos: [subA, subB, "ssh://jc@box"], activeTheme: "claude" }))

    normalizeSavedRepos()

    const after = JSON.parse(fs.readFileSync(statePath(), "utf8")) as Record<string, unknown>
    expect(after.savedRepos).toEqual([resolveRepoRoot(subA), "ssh://jc@box"])
    expect(fs.realpathSync(resolveRepoRoot(subA))).toBe(fs.realpathSync(repo))
    expect(after.activeTheme).toBe("claude")
  })

  test("no-op when every entry is already canonical (file left untouched)", () => {
    addSavedRepo("/already/canonical", { skipGate: true })
    const before = fs.statSync(statePath()).mtimeMs
    normalizeSavedRepos()
    expect(storedRepos()).toEqual(["/already/canonical"])
    expect(fs.statSync(statePath()).mtimeMs).toBe(before)
  })
})

describe("remote projects", () => {
  test("remoteRepoKey includes the port only when set", () => {
    expect(remoteRepoKey("box", "jc", 2222)).toBe("ssh://jc@box:2222")
    expect(remoteRepoKey("box", "jc")).toBe("ssh://jc@box")
  })

  test("getRemoteRepos returns {} when absent and rejects a malformed blob", () => {
    expect(getRemoteRepos()).toEqual({})
    fs.mkdirSync(path.dirname(statePath()), { recursive: true })
    fs.writeFileSync(statePath(), JSON.stringify({ remoteRepos: ["not", "a", "map"] }))
    expect(getRemoteRepos()).toEqual({})
    const config = { host: "box", user: "jc", basePath: "/srv", auth: { kind: "key" as const } }
    fs.writeFileSync(statePath(), JSON.stringify({ remoteRepos: { "ssh://jc@box": config } }))
    expect(getRemoteRepos()).toEqual({ "ssh://jc@box": config })
  })
})
