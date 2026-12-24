import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  matchRepo,
  normalizeRemoteUrl,
  repoIdentities,
  unpushedCommits,
} from "@sma1lboy/rove-core/machines/repo-identity.ts"
import { describe, expect, test } from "vitest"

describe("normalizeRemoteUrl", () => {
  test("every common form of one GitHub remote compares equal", () => {
    const forms = [
      "git@github.com:Sma1lboy/rove.git",
      "https://github.com/Sma1lboy/rove",
      "https://github.com/sma1lboy/rove.git/",
      "ssh://git@github.com/Sma1lboy/rove.git",
      "ssh://git@github.com:22/Sma1lboy/rove",
      "ssh://git@ssh.github.com:443/Sma1lboy/rove.git",
      "https://user:token@github.com/Sma1lboy/rove",
    ]
    expect(new Set(forms.map(normalizeRemoteUrl))).toEqual(new Set(["github.com/sma1lboy/rove"]))
  })

  test("different repos stay different", () => {
    expect(normalizeRemoteUrl("git@github.com:me/a.git")).not.toBe(normalizeRemoteUrl("git@github.com:me/b.git"))
  })
})

describe("matchRepo", () => {
  const candidates = [
    { path: "/Users/me/i/rove", identity: { origin: "github.com/me/rove", root: "aaa" } },
    { path: "/Users/me/fork", identity: { origin: "github.com/other/rove", root: "aaa" } },
    { path: "/Users/me/app", identity: { origin: "github.com/me/app", root: "bbb" } },
  ]

  test("a shared root commit wins over the remote's name", () => {
    expect(matchRepo({ origin: "github.com/other/rove", root: "aaa" }, candidates)).toBe("/Users/me/i/rove")
  })

  test("without a root (a shallow clone) the origin decides", () => {
    expect(matchRepo({ origin: "github.com/me/app" }, candidates)).toBe("/Users/me/app")
  })

  test("nothing in common is no match, not a guess", () => {
    expect(matchRepo({ origin: "github.com/me/zzz", root: "ccc" }, candidates)).toBeNull()
  })
})

describe("unpushedCommits", () => {
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" })
  const setup = () => {
    const root = mkdtempSync(join(tmpdir(), "rove-unpushed-"))
    const origin = join(root, "origin.git")
    const work = join(root, "work")
    execFileSync("git", ["init", "-q", "--bare", origin])
    execFileSync("git", ["clone", "-q", origin, work])
    git(work, "commit", "-q", "--allow-empty", "-m", "one")
    git(work, "branch", "-M", "main")
    git(work, "push", "-q", "-u", "origin", "main")
    return { root, work }
  }

  test("a pushed branch has none; a commit past its upstream counts", () => {
    const { root, work } = setup()
    try {
      expect(unpushedCommits(work, "main")).toBe(0)
      git(work, "commit", "-q", "--allow-empty", "-m", "two")
      expect(unpushedCommits(work, "main")).toBe(1)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("a branch with no upstream counts what no remote reaches", () => {
    const { root, work } = setup()
    try {
      git(work, "switch", "-q", "-c", "feat/x")
      expect(unpushedCommits(work, "feat/x")).toBe(0)
      git(work, "commit", "-q", "--allow-empty", "-m", "local only")
      expect(unpushedCommits(work, "feat/x")).toBe(1)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("a ref this checkout does not have is not judged", () => {
    const { root, work } = setup()
    try {
      expect(unpushedCommits(work, "only-on-the-other-machine")).toBeNull()
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

test("repoIdentities reads a root only when asked or when there is no origin, and drops non-repos", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rove-identities-"))
  const at = (name: string) => join(dir, name)
  const git = (name: string, ...args: string[]) =>
    execFileSync("git", ["-C", at(name), "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" })
  try {
    for (const name of ["cloned", "local", "empty", "folder"]) mkdirSync(at(name))
    for (const name of ["cloned", "local", "empty"]) git(name, "init", "-q")
    for (const name of ["cloned", "local"]) git(name, "commit", "-q", "--allow-empty", "-m", name)
    git("cloned", "remote", "add", "origin", "git@github.com:Me/App.git")
    const root = (name: string) => git(name, "rev-parse", "HEAD").trim()
    const paths = [at("folder"), at("local"), at("missing"), at("cloned"), at("empty")]
    const origin = "github.com/me/app"
    expect(await repoIdentities(paths, false)).toEqual([
      { path: at("local"), identity: { root: root("local") } },
      { path: at("cloned"), identity: { origin } },
      { path: at("empty"), identity: {} },
    ])
    expect((await repoIdentities(paths, true))[1]?.identity).toEqual({ origin, root: root("cloned") })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
