import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { listFiles, listIgnoredFiles } from "@sma1lboy/rove-core/worktree/git-status.ts"
import { afterEach, beforeEach, expect, test } from "vitest"

let repo = ""
const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args])
const put = (path: string, text = "x\n") => {
  mkdirSync(dirname(join(repo, path)), { recursive: true })
  writeFileSync(join(repo, path), text)
}

beforeEach(() => {
  repo = realpathSync(mkdtempSync(join(tmpdir(), "rove-ignored-")))
})
afterEach(() => rmSync(repo, { recursive: true, force: true }))

test("lists what Git ignores, without packages, tool caches or other worktrees", async () => {
  git("init", "-q")
  put(".gitignore", ".env*\n!.env.example\ndist/\nnode_modules/\n.next/\n.trees/\nrefs/\n*.log\n")
  put("src/a.ts")
  put(".env.example")
  git("add", "-A")
  git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "one")
  put(".env.local")
  put("src/deep/run.log")
  put("new folder/ü.log")
  put("new folder/kept.ts")
  put("dist/js/app.js")
  put("dist/node_modules/p/index.js")
  put("node_modules/p/index.js")
  put(".next/server.js")
  put("refs/other/readme.md")
  execFileSync("git", ["init", "-q", join(repo, "refs/other")])
  git("worktree", "add", "-q", join(repo, ".trees/one"))
  const ignored = [".env.local", "dist/js/app.js", "new folder/ü.log", "refs/other/readme.md", "src/deep/run.log"]
  expect((await listIgnoredFiles(repo)).sort()).toEqual(ignored)
  expect(await listFiles(repo)).toEqual([".env.example", ".gitignore", "new folder/kept.ts", "src/a.ts"])
})

test("a folder without Git has no ignored files", async () => {
  put("a.md")
  expect(await listIgnoredFiles(repo)).toEqual([])
})

test("a folder without Git still lists the worktrees in it", async () => {
  put("one/.git", "gitdir: /elsewhere\n")
  put("one/a.md")
  expect(await listFiles(repo)).toEqual(["one/.git", "one/a.md"])
})

test("stops at 50,000 ignored files", async () => {
  git("init", "-q")
  put(".gitignore", "*.log\nout/\n")
  put("out/last.txt")
  for (let i = 0; i < 50_000; i++) writeFileSync(join(repo, `${i}.log`), "")
  expect(await listIgnoredFiles(repo)).toHaveLength(50_000)
}, 60_000)
