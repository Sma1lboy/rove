import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { spotlightLeftover } from "@sma1lboy/rove-api/cli/api/handlers/worktree/spotlight-leftover.ts"
import { afterEach, beforeEach, describe, expect, test } from "vitest"

const BASELINE = "refs/rove/spotlight/baseline"
let root: string
let repo: string

const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim()
const put = (file: string, text: string) => writeFileSync(join(repo, file), text)
const read = (file: string) => readFileSync(join(repo, file), "utf8")
const hasRef = (ref: string) => spawnSync("git", ["rev-parse", "-q", "--verify", ref], { cwd: repo }).status === 0
const commandIn = (hint: string | null) => hint?.split("`")[3] ?? "exit 99"
const run = (command: string) => spawnSync("sh", ["-c", command], { cwd: root, encoding: "utf8" })

function mirror() {
  git("update-ref", BASELINE, git("commit-tree", "-m", "rove spotlight", "HEAD^{tree}"))
  put("changed.txt", "from the worktree\n")
  rmSync(join(repo, "deleted.txt"))
  put("added file.txt", "from the worktree\n")
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "rove spotlight ")))
  repo = join(root, "my repo")
  mkdirSync(repo)
  git("init", "-q", "-b", "main")
  git("config", "user.name", "t")
  git("config", "user.email", "t@example.com")
  for (const file of ["changed.txt", "deleted.txt", "untouched.txt"]) put(file, "original\n")
  git("add", ".")
  git("commit", "-qm", "base")
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe("a repository spotlight left mirrored", () => {
  test("the printed command brings back changed and deleted files and drops added ones", () => {
    mirror()
    const head = git("rev-parse", "HEAD")
    const ran = run(commandIn(spotlightLeftover([], repo)))
    expect(ran.stderr).toBe("")
    expect(ran.status).toBe(0)
    expect(read("changed.txt")).toBe("original\n")
    expect(read("deleted.txt")).toBe("original\n")
    expect(existsSync(join(repo, "added file.txt"))).toBe(false)
    expect(git("status", "--porcelain")).toBe("")
    expect(git("rev-parse", "HEAD")).toBe(head)
    expect(hasRef(BASELINE)).toBe(false)
    expect(spotlightLeftover([], repo)).toBeNull()
  })

  test("everything that was there is in the copy: later edits, ignored files, a merge in progress", () => {
    mirror()
    put(".gitignore", "*.o\n")
    put("untouched.txt", "typed after the crash\n")
    rmSync(join(repo, "deleted.txt"), { force: true })
    mkdirSync(join(repo, "deleted.txt"))
    put("deleted.txt/built.o", "ignored\n")
    writeFileSync(join(repo, ".git", "MERGE_HEAD"), `${git("rev-parse", "HEAD")}\n`)
    expect(run(commandIn(spotlightLeftover([], repo))).status).toBe(0)
    expect(read("untouched.txt")).toBe("original\n")
    expect(read("deleted.txt")).toBe("original\n")
    const copied = (file: string) => readFileSync(join(`${repo}.before-restore`, file), "utf8")
    expect(copied("untouched.txt")).toBe("typed after the crash\n")
    expect(copied("deleted.txt/built.o")).toBe("ignored\n")
    expect(copied(".git/MERGE_HEAD")).toContain(git("rev-parse", "HEAD"))
  })

  test("commits made there after the crash stay", () => {
    mirror()
    put("later.txt", "committed later\n")
    git("add", "later.txt")
    git("commit", "-qm", "later", "--", "later.txt")
    expect(run(commandIn(spotlightLeftover([], repo))).status).toBe(0)
    expect(read("later.txt")).toBe("committed later\n")
    expect(git("status", "--porcelain")).toBe("")
  })

  test("without a baseline the command touches nothing, not even the index", () => {
    mirror()
    const command = commandIn(spotlightLeftover([], repo))
    git("update-ref", "-d", BASELINE)
    const before = git("status", "--porcelain")
    expect(run(command).status).not.toBe(0)
    expect(git("status", "--porcelain")).toBe(before)
    expect(existsSync(`${repo}.before-restore`)).toBe(false)
  })

  test("a copy that cannot be made stops the restore, and an earlier copy is never overwritten", () => {
    mirror()
    mkdirSync(`${repo}.before-restore`)
    expect(run(commandIn(spotlightLeftover([], repo))).status).not.toBe(0)
    expect(read("changed.txt")).toBe("from the worktree\n")
    expect(existsSync(join(`${repo}.before-restore`, "my repo"))).toBe(false)
    expect(hasRef(BASELINE)).toBe(true)
  })

  test("a main checkout that is a submodule is found too", () => {
    const outer = join(root, "outer")
    mkdirSync(outer)
    execFileSync("git", ["init", "-q", outer])
    execFileSync("git", ["-c", "protocol.file.allow=always", "submodule", "--quiet", "add", repo, "sub"], {
      cwd: outer,
    })
    repo = join(outer, "sub")
    mirror()
    expect(run(commandIn(spotlightLeftover([], repo))).status).toBe(0)
    expect(read("changed.txt")).toBe("original\n")
  })

  test("asked from a linked worktree, it restores the main checkout and leaves the worktree alone", () => {
    const linked = join(root, "linked")
    git("worktree", "add", "-q", linked)
    mirror()
    writeFileSync(join(linked, "changed.txt"), "agent work\n")
    expect(run(commandIn(spotlightLeftover(["--off", "--repo", linked], root))).status).toBe(0)
    expect(read("changed.txt")).toBe("original\n")
    expect(readFileSync(join(linked, "changed.txt"), "utf8")).toBe("agent work\n")
  })
})
