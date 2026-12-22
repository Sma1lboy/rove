import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { probeGitWorktree } from "@sma1lboy/rove-core/state/repos/git-root-fs.ts"
import { inspectRepo, isGitRepo, resolveMainRepoRoot, resolveRepoRoot } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest"

const GIT_ENV = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" }

function runGit(cwd: string, args: string[], extraEnv: Record<string, string> = {}) {
  return spawnSync("git", args, { cwd, env: { ...GIT_ENV, ...extraEnv }, encoding: "utf8", shell: false })
}

function refResolveRepoRoot(absPath: string, extraEnv: Record<string, string> = {}): string {
  const r = runGit(absPath, ["rev-parse", "--show-toplevel"], extraEnv)
  if (r.status !== 0) return absPath
  const top = (r.stdout ?? "").trim()
  if (!top) return absPath
  try {
    if (fs.realpathSync(absPath) === fs.realpathSync(top)) return absPath
  } catch {}
  return top
}

function refIsGitRepo(absPath: string, extraEnv: Record<string, string> = {}): boolean {
  const r = runGit(absPath, ["rev-parse", "--is-inside-work-tree"], extraEnv)
  return r.status === 0 && (r.stdout ?? "").trim() === "true"
}

function refResolveMainRepoRoot(absPath: string, extraEnv: Record<string, string> = {}): string {
  const r = runGit(absPath, ["worktree", "list", "--porcelain"], extraEnv)
  if (r.status !== 0) return refResolveRepoRoot(absPath, extraEnv)
  const first = (r.stdout ?? "")
    .split(/\r?\n/)
    .find((line) => line.startsWith("worktree "))
    ?.slice("worktree ".length)
    .trim()
  return first || refResolveRepoRoot(absPath, extraEnv)
}

function refInspectRepo(absPath: string, extraEnv: Record<string, string> = {}) {
  const r = runGit(absPath, ["worktree", "list", "--porcelain"], extraEnv)
  const stdout = r.status === 0 ? (r.stdout ?? "") : ""
  const first = stdout
    .split(/\r?\n/)
    .find((line) => line.startsWith("worktree "))
    ?.slice("worktree ".length)
    .trim()
  const usable = r.status === 0 && !/^bare$/m.test(stdout)
  return { root: (usable && first) || absPath, usable }
}

interface Fixture {
  root: string
  main: string
  sub: string
  wt: string
  wtSub: string
  sm: string
  smSub: string
  symMain: string
  symSub: string
  symParentRepo: string
  symParentSub: string
  dotGit: string
  bare: string
  plain: string
  missing: string
  altWorkTree: string
  altGitDir: string
}

let fx: Fixture

beforeAll(() => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rove-fs-parity-"))
  const mustGit = (cwd: string, args: string[]) => {
    const r = runGit(cwd, args)
    if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`)
  }

  const main = path.join(root, "main")
  fs.mkdirSync(main)
  mustGit(main, ["init", "-b", "main"])
  mustGit(main, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "--allow-empty", "-m", "init"])
  const sub = path.join(main, "packages", "rove")
  fs.mkdirSync(sub, { recursive: true })

  const wt = path.join(root, "wt1")
  mustGit(main, ["worktree", "add", wt, "-b", "feat"])
  const wtSub = path.join(wt, "deep", "dir")
  fs.mkdirSync(wtSub, { recursive: true })

  const subSrc = path.join(root, "sub-src")
  fs.mkdirSync(subSrc)
  mustGit(subSrc, ["init", "-b", "main"])
  mustGit(subSrc, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "--allow-empty", "-m", "sub"])
  mustGit(main, ["-c", "protocol.file.allow=always", "submodule", "add", subSrc, "vendor/opentui"])
  const sm = path.join(main, "vendor", "opentui")
  const smSub = path.join(sm, "src")
  fs.mkdirSync(smSub, { recursive: true })

  const symMain = path.join(root, "sym-main")
  const symSub = path.join(root, "sym-sub")
  const symParent = path.join(root, "sym-parent")
  fs.symlinkSync(main, symMain)
  fs.symlinkSync(sub, symSub)
  fs.symlinkSync(root, symParent)

  const bare = path.join(root, "bare.git")
  fs.mkdirSync(bare)
  mustGit(bare, ["init", "--bare"])

  const plain = path.join(root, "plain")
  fs.mkdirSync(plain)

  const altWorkTree = path.join(root, "alt-wt")
  const altGitDir = path.join(root, "alt-gitdir")
  fs.mkdirSync(altWorkTree)
  mustGit(altWorkTree, ["init", "--separate-git-dir", altGitDir, "-b", "main"])
  fs.rmSync(path.join(altWorkTree, ".git"))

  fx = {
    root,
    main,
    sub,
    wt,
    wtSub,
    sm,
    smSub,
    symMain,
    symSub,
    symParentRepo: path.join(symParent, "main"),
    symParentSub: path.join(symParent, "main", "packages", "rove"),
    dotGit: path.join(main, ".git"),
    bare,
    plain,
    missing: path.join(root, "missing"),
    altWorkTree,
    altGitDir,
  }
})

afterAll(() => {
  fs.rmSync(fx.root, { recursive: true, force: true })
})

describe("repos pure-FS discovery parity with git", () => {
  test.each([
    ["normal repo", () => fx.main, "worktree"],
    ["repo subdirectory", () => fx.sub, "worktree"],
    ["linked worktree", () => fx.wt, "worktree"],
    ["linked worktree subdirectory", () => fx.wtSub, "worktree"],
    ["submodule", () => fx.sm, "worktree"],
    ["submodule subdirectory", () => fx.smSub, "worktree"],
    ["symlink to repo root", () => fx.symMain, "worktree"],
    ["symlink to subdirectory", () => fx.symSub, "worktree"],
    ["repo via symlinked parent", () => fx.symParentRepo, "worktree"],
    ["subdir via symlinked parent", () => fx.symParentSub, "worktree"],
    ["inside .git directory", () => fx.dotGit, "fallback"],
    ["bare repository", () => fx.bare, "fallback"],
    ["non-git directory", () => fx.plain, "not-git"],
    ["missing directory", () => fx.missing, "not-git"],
  ] as const)("%s matches git outputs", async (_label, getPath, expectedProbeKind) => {
    const target = getPath()
    expect(probeGitWorktree(target).kind).toBe(expectedProbeKind)
    expect(isGitRepo(target)).toBe(refIsGitRepo(target))
    expect(resolveRepoRoot(target)).toBe(refResolveRepoRoot(target))
    expect(resolveMainRepoRoot(target)).toBe(refResolveMainRepoRoot(target))
    expect(await inspectRepo(target)).toEqual(refInspectRepo(target))
  })

  test("falls back to git when GIT_DIR and GIT_WORK_TREE are set", async () => {
    vi.stubEnv("GIT_DIR", fx.altGitDir)
    vi.stubEnv("GIT_WORK_TREE", fx.altWorkTree)
    try {
      const env = { GIT_DIR: fx.altGitDir, GIT_WORK_TREE: fx.altWorkTree }
      expect(probeGitWorktree(fx.altWorkTree).kind).toBe("fallback")
      expect(isGitRepo(fx.altWorkTree)).toBe(refIsGitRepo(fx.altWorkTree, env))
      expect(resolveRepoRoot(fx.altWorkTree)).toBe(refResolveRepoRoot(fx.altWorkTree, env))
      expect(resolveMainRepoRoot(fx.altWorkTree)).toBe(refResolveMainRepoRoot(fx.altWorkTree, env))
      expect(await inspectRepo(fx.altWorkTree)).toEqual(refInspectRepo(fx.altWorkTree, env))
    } finally {
      vi.unstubAllEnvs()
    }
  })
})
