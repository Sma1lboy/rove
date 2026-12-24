import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { refusePathOutside } from "@sma1lboy/rove-api/cli/api/runtime/file-limit.ts"
import type { ApiParams } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { describe, expect, it } from "vitest"
import { BELOW, HERE, base, mcp, worktree } from "./worktree-limits-fixture.ts"

const git = (...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
    cwd: worktree,
    stdio: "ignore",
  })
const put = (path: string, text: string) => writeFileSync(join(worktree, path), text)
const ask = (verb: string, params: ApiParams = {}) => mcp("standard", verb, { "task-id": HERE, ...params })
const full = (verb: string, params: ApiParams = {}) => mcp("full", verb, { "task-id": HERE, ...params })
const long = Array.from({ length: 6000 }, (_, i) => `line ${i} of a long file`)

describe("what a caller held to the worktree is told about it", () => {
  it("is word for word what the owner is told", async () => {
    put("crlf.txt", "one\r\ntwo\r\nthree\r\n")
    put("no-end.txt", "one\ntwo")
    put("old-name.txt", "a\nb\nc\nd\ne\nf\ng\nh\n")
    put("中文 name.md", "一\n二\n")
    put("spaces.txt", "if (a) {\nb\n}\n")
    put("long.txt", long.join("\n"))
    put("bytes.bin", "\0\u0001binary")
    git("add", "-A")
    git("commit", "-m", "more")
    put("crlf.txt", "one\r\n2\r\nthree\r\n")
    put("no-end.txt", "one\n2")
    renameSync(join(worktree, "old-name.txt"), join(worktree, "new-name.txt"))
    git("add", "-A", "old-name.txt", "new-name.txt")
    put("new-name.txt", "a\nb\nc\nd\ne\nf\ng\nH\n")
    put("中文 name.md", "一\n二二\n")
    put("spaces.txt", "if (a) {\n    b\n  c\n}\n")
    put("long.txt", long.map((line, i) => (i % 3 ? line : `${line}, changed`)).join("\n"))
    put("bytes.bin", "\0\u0002binary")
    put("untracked.md", "new 一 text\nlast line without an end")
    put("empty.txt", "")
    put("cafe\u0301.txt", "decomposed name")
    put("lone-cr.txt", "one\ntwo\r")
    symlinkSync("docs/note.md", join(worktree, "inner.md"))
    const paths = ["crlf.txt", "no-end.txt", "new-name.txt", "old-name.txt", "中文 name.md", "spaces.txt", "long.txt"]
    paths.push("bytes.bin", "untracked.md", "empty.txt", "gone.md", "docs/note.md", "docs")
    paths.push("cafe\u0301.txt", "lone-cr.txt", "inner.md")
    const ways: ApiParams[] = [{ scope: "working" }, { scope: "task" }]
    ways.push({ scope: "working", "ignore-whitespace": true })
    for (const path of paths) {
      for (const more of ways) {
        const wanted = await full("worktree-diff-file", { path, ...more })
        expect(await ask("worktree-diff-file", { path, ...more }), `${path} ${JSON.stringify(more)}`).toBe(wanted)
      }
    }
    expect(await full("worktree-diff-file", { path: "untracked.md", scope: "working" })).toContain("new 一 text")
    expect(await ask("worktree-diff")).toBe(await full("worktree-diff"))
    expect(await ask("worktree-files", { dir: "docs" })).toBe(await full("worktree-files", { dir: "docs" }))
    const searches: ApiParams[] = [
      { query: "二" },
      { query: "line 59" },
      { query: "LAST", "match-case": true },
      { query: "^one$", regex: true },
      { query: "fake", dir: "docs" },
    ]
    for (const params of searches)
      expect(await ask("worktree-search", params), String(params.query)).toBe(await full("worktree-search", params))
    git("config", "diff.mnemonicPrefix", "true")
    const wanted = await full("worktree-diff-file", { path: "crlf.txt", scope: "working" })
    expect(wanted).toContain("+++ b/crlf.txt")
    expect(await ask("worktree-diff-file", { path: "crlf.txt", scope: "working" })).toBe(wanted)
  }, 60_000)

  it.skipIf(process.platform !== "darwin")("reaches a worktree registered in other letter case", async () => {
    const real = join(base, "WorkTree")
    renameSync(worktree, `${worktree}-moved`)
    renameSync(`${worktree}-moved`, real)
    expect(await ask("worktree-text", { path: "docs/note.md" })).toContain("inside the worktree")
  })

  it("saves by the real path of a worktree that is reached through a link", async () => {
    const real = `${worktree}-real`
    renameSync(worktree, real)
    symlinkSync(real, worktree)
    for (const path of [join(real, "docs", "new.md"), join(worktree, "docs", "other.md")]) {
      await ask("worktree-write", { path, text: "saved" })
      expect(readFileSync(path, "utf8"), path).toBe("saved")
    }
  })
})

it("does not let a limited caller choose where a screenshot is saved", async () => {
  const out = join(base, "outside", "shot.png")
  expect(await ask("web", { action: "screenshot", out })).toContain("MCP_FORBIDDEN")
  const steps = JSON.stringify([{ action: "snap" }, { action: "screenshot", out }])
  expect(await ask("web", { action: "batch", steps })).toContain("MCP_FORBIDDEN")
  expect(await ask("web", { action: "batch", steps: JSON.stringify([{ action: "snap" }]) })).not.toContain(
    "MCP_FORBIDDEN",
  )
  expect(existsSync(out)).toBe(false)
})

describe("git folders inside the worktree", () => {
  const SECRET = "url = https://token@example.com/x.git"
  const separate = () => {
    mkdirSync(join(worktree, "vendor", "lib"), { recursive: true })
    git("init", "-q", "--separate-git-dir", join(worktree, "vendor", "meta"), join(worktree, "vendor", "lib"))
    writeFileSync(join(worktree, "vendor", "meta", "config"), SECRET)
    writeFileSync(join(worktree, "vendor", "meta", "hooks", "note"), SECRET)
  }

  it("are closed to a limited caller under any name, for reads, lists, searches and writes", async () => {
    separate()
    symlinkSync("vendor/meta", join(worktree, "alias"))
    for (const path of ["vendor/meta/config", "vendor/meta/hooks/note", "alias/config"]) {
      for (const [verb, more] of [
        ["worktree-file", {}],
        ["worktree-file-part", {}],
        ["worktree-text", {}],
        ["worktree-diff-file", { scope: "working" }],
      ] as const) {
        expect(await ask(verb, { path, ...more }), `${verb} ${path}`).not.toContain("token@")
      }
      expect(await ask("worktree-write", { path, text: "x" }), path).toContain("off limits")
      expect(readFileSync(join(worktree, path), "utf8")).toBe(SECRET)
    }
    const fresh = join(worktree, "vendor", "meta", "hooks", "pre-commit")
    expect(await ask("worktree-write", { path: "vendor/meta/hooks/pre-commit", text: "x" })).toContain("off limits")
    expect(existsSync(fresh)).toBe(false)
    for (const dir of ["vendor/meta", "vendor/meta/hooks", "alias"])
      expect(await ask("worktree-files", { dir }), dir).toContain("off limits")
    expect(await ask("worktree-files")).not.toContain("vendor/meta")
    expect(await ask("worktree-search", { query: "token@" })).not.toContain("https://")
    expect(await ask("worktree-search", { query: "token@", dir: "vendor/meta" })).not.toContain("https://")
    expect(await ask("dispatch", { "prompt-file": join(worktree, "vendor", "meta", "config") })).toContain("off limits")
    expect(await full("worktree-text", { path: "vendor/meta/config" })).toContain("token@")
    expect(await full("worktree-diff")).toContain("vendor/meta")
    expect(await ask("worktree-diff")).not.toContain("vendor/meta")
    put("vendor/mine.md", "my own line")
    for (const path of [".", "vendor/", "vendor/meta/"]) {
      expect(await full("worktree-diff-file", { path, scope: "working" }), path).toContain("token@")
      expect(await ask("worktree-diff-file", { path, scope: "working" }), path).not.toContain("token@")
    }
    expect(await ask("worktree-diff-file", { path: "vendor/", scope: "working" })).toContain("my own line")
    put(".gitignore", "vendor/\n*.log\n")
    put("run.log", "x")
    expect(await full("worktree-files", { ignored: true })).toContain("vendor/meta/config")
    const listed = await ask("worktree-files", { ignored: true })
    expect(listed).toContain("run.log")
    expect(listed).not.toContain("vendor/meta")
  })

  it("are closed to diffs of a session opened below the top of its repository, whatever git is set to print", async () => {
    git("init", "-q", "--bare", join(worktree, "docs", "fix.git"))
    put("docs/fix.git/config", SECRET)
    git("add", "-A", "docs")
    put("docs/note.md", "my own line")
    put("docs/fix.git/untracked", SECRET)
    const below = (mode: "standard" | "full", verb: string, params: ApiParams = {}) =>
      mcp(mode, verb, { "task-id": BELOW, ...params })
    const settings = [[], ["color.ui", "always"], ["color.diff", "always"], ["diff.noprefix", "true"]]
    for (const setting of [...settings, ["diff.dstPrefix", "x/y/"]]) {
      if (setting.length > 0) git("config", ...setting)
      const params = { path: ".", scope: "working" }
      expect(await below("full", "worktree-diff-file", params), String(setting)).toContain("token@")
      const shown = await below("standard", "worktree-diff-file", params)
      expect(shown, String(setting)).toContain("my own line")
      expect(shown, String(setting)).not.toContain("token@")
    }
    expect(await below("full", "worktree-diff")).toContain("fix.git/config")
    expect(await below("standard", "worktree-diff")).not.toContain("fix.git")
    expect(await below("standard", "worktree-diff-file", { path: "fix.git/", scope: "working" })).toContain(
      "off limits",
    )
  })

  it("are closed outside the worktree too, while the files around them are not", async () => {
    const shelf = join(base, "outside", "shelf")
    mkdirSync(join(shelf, "deep"), { recursive: true })
    git("init", "-q", "--bare", join(shelf, "bare.git"))
    git("init", "-q", join(shelf, "repo"))
    const closed = [join(shelf, "bare.git", "config"), join(shelf, "repo", ".git", "config")]
    for (const path of closed) writeFileSync(path, SECRET)
    writeFileSync(join(shelf, "deep", "plain.txt"), "plain token@ text")
    for (const path of closed) {
      expect(await full("worktree-text", { path }), path).toContain("token@")
      expect(await ask("worktree-text", { path }), path).toContain("off limits")
    }
    for (const dir of [join(shelf, "bare.git"), join(shelf, "bare.git", "hooks"), join(shelf, "repo", ".git")])
      expect(await ask("worktree-files", { dir }), dir).toContain("off limits")
    expect(await full("worktree-search", { query: "token@", dir: shelf })).toContain("https://")
    const found = await ask("worktree-search", { query: "token@", dir: shelf })
    expect(found).toContain("deep/plain.txt")
    expect(found).toContain('"fileCount": 1')
    expect(found).not.toContain("https://")
  })

  it("are closed when HEAD is a link that leads nowhere, and to the check documents use", async () => {
    separate()
    const meta = join(worktree, "vendor", "meta")
    rmSync(join(meta, "HEAD"))
    symlinkSync("refs/heads/main", join(meta, "HEAD"))
    expect(existsSync(join(meta, "HEAD"))).toBe(false)
    expect(await ask("worktree-text", { path: "vendor/meta/config" })).toContain("off limits")
    for (const path of [join(meta, "config"), join(meta, "hooks", "new"), join(worktree, ".git", "config")])
      await expect(refusePathOutside(worktree, path, "inbound:here"), path).rejects.toThrow("off limits")
    await refusePathOutside(worktree, join(worktree, "docs", "new.md"), "inbound:here")
  })

  it("are closed under other spellings of .git", async () => {
    const config = join(worktree, ".git", "config")
    const kept = readFileSync(config, "utf8")
    const spellings = [".git", ".GIT", ".Git", ".g\u200cit", ".gi\u200dt", "\ufeff.git", "git~1", ".git.", ".git "]
    for (const name of spellings) {
      for (const path of [`${name}/config`, `docs/../${name}/config`]) {
        expect(await ask("worktree-text", { path }), path).not.toContain("repositoryformatversion")
        expect(await ask("worktree-file", { path }), path).not.toContain("repositoryformatversion")
        await ask("worktree-write", { path, text: "x" })
      }
      await ask("worktree-write", { path: `${name}/hooks/pre-commit`, text: "x" })
    }
    expect(readFileSync(config, "utf8")).toBe(kept)
    expect(existsSync(join(worktree, ".git", "hooks", "pre-commit"))).toBe(false)
    expect(existsSync(join(base, "outside", "config"))).toBe(false)
  })
})
