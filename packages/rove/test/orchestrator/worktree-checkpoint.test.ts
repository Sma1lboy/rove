import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { LocalExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import {
  CHECKPOINT_RETENTION,
  type CheckpointDeps,
  deleteTaskCheckpoints,
  listCheckpoints,
  pruneCheckpoints,
  takeCheckpoint,
} from "@sma1lboy/rove-core/orchestrator/worktree/checkpoint.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import { removeStaleTempIndexes } from "@sma1lboy/rove-core/orchestrator/worktree/rewind/temp-index.ts"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

let tmpRoot: string
let repo: string
let wt: string
const TASK = "task-abc123"

vi.setConfig({ testTimeout: 30_000 })

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" })
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`)
  return r.stdout
}

function put(rel: string, content: string): void {
  fs.mkdirSync(path.dirname(path.join(wt, rel)), { recursive: true })
  fs.writeFileSync(path.join(wt, rel), content)
}

const read = (rel: string): string => fs.readFileSync(path.join(wt, rel), "utf8")
const has = (rel: string): boolean => fs.existsSync(path.join(wt, rel))
const mgr = (): GitWorktreeManager => new GitWorktreeManager()

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "rove-ckpt-"))
  repo = path.join(tmpRoot, "repo")
  fs.mkdirSync(repo)
  git(repo, "init", "-q", ".")
  git(repo, "config", "user.email", "test@example.com")
  git(repo, "config", "user.name", "Test")
  fs.writeFileSync(path.join(repo, "a.txt"), "a0\n")
  fs.writeFileSync(path.join(repo, "b.txt"), "b0\n")
  fs.writeFileSync(path.join(repo, ".gitignore"), "node_modules/\n*.log\n")
  git(repo, "add", "-A")
  git(repo, "commit", "-qm", "init")
  wt = path.join(tmpRoot, "wt")
  git(repo, "worktree", "add", "-q", wt, "-b", "feature")
})

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true })
})

const inCheckpoint = (n: number, file: string): string =>
  git(repo, "show", `refs/rove/checkpoints/${TASK}/${n}:${file}`)
const filesIn = (n: number): string[] =>
  git(repo, "ls-tree", "-r", "--name-only", `refs/rove/checkpoints/${TASK}/${n}`).split("\n").filter(Boolean)

test("a checkpoint holds modified, added, deleted and untracked files, never ignored ones, and moves nothing", async () => {
  put("a.txt", "a1\n")
  fs.rmSync(path.join(wt, "b.txt"))
  put("staged-new.txt", "s\n")
  git(wt, "add", "staged-new.txt")
  put("src/untracked.txt", "u\n")
  put("node_modules/dep/index.js", "x\n")
  put("debug.log", "x\n")
  const headBefore = git(wt, "rev-parse", "HEAD")
  const statusBefore = git(wt, "status", "--porcelain")

  const res = await mgr().takeCheckpoint(wt, TASK, { tabId: "tab-2" })

  expect(res.created && res.checkpoint.n).toBe(1)
  expect(inCheckpoint(1, "a.txt")).toBe("a1\n")
  expect(inCheckpoint(1, "staged-new.txt")).toBe("s\n")
  expect(inCheckpoint(1, "src/untracked.txt")).toBe("u\n")
  expect(filesIn(1)).toEqual([".gitignore", "a.txt", "src/untracked.txt", "staged-new.txt"].sort())
  expect(git(repo, "rev-parse", `refs/rove/checkpoints/${TASK}/1^`).trim()).toBe(headBefore.trim())
  expect(git(repo, "log", "-1", "--format=%s", `refs/rove/checkpoints/${TASK}/1`).trim()).toMatch(
    /^rove checkpoint 1 tab-2 notes=[0-9a-f]+ \d{4}-\d\d-\d\dT[\d:.]+Z$/,
  )
  expect(git(wt, "rev-parse", "HEAD")).toBe(headBefore)
  expect(git(wt, "status", "--porcelain")).toBe(statusBefore)
  expect((await mgr().listCheckpoints(wt, TASK)).map((c) => [c.n, c.tabId])).toEqual([[1, "tab-2"]])
})

test("an unchanged tree is skipped, and any change takes the next number", async () => {
  const first = await mgr().takeCheckpoint(wt, TASK)
  const again = await mgr().takeCheckpoint(wt, TASK)
  expect(first.created).toBe(true)
  expect(again.created).toBe(false)
  expect(again.checkpoint.n).toBe(1)

  put("a.txt", "a1\n")
  const next = await mgr().takeCheckpoint(wt, TASK)
  expect(next.created && next.checkpoint.n).toBe(2)

  put("a.txt", "a0\n")
  const third = await mgr().takeCheckpoint(wt, TASK)
  expect(third.created && third.checkpoint.n).toBe(3)
  expect(third.checkpoint.kind).toBeUndefined()

  put("new.txt", "new\n")
  await mgr().takeCheckpoint(wt, TASK)
  git(wt, "add", "-A")
  const staged = await mgr().takeCheckpoint(wt, TASK)
  expect(staged).toMatchObject({ created: true, checkpoint: { n: 5, kind: "end" } })
})

test("rewind makes the tree equal the target — deleting later files, restoring deleted ones — without moving HEAD", async () => {
  put("a.txt", "a1\n")
  put("keep/nested/deep.txt", "d1\n")
  await mgr().takeCheckpoint(wt, TASK)

  put("a.txt", "a2\n")
  fs.rmSync(path.join(wt, "b.txt"))
  fs.rmSync(path.join(wt, "keep"), { recursive: true })
  put("created-later.txt", "later\n")
  put("newdir/also.txt", "later\n")
  put("node_modules/dep/index.js", "ignored work\n")
  await mgr().takeCheckpoint(wt, TASK)
  const headBefore = git(wt, "rev-parse", "HEAD")
  const branchBefore = git(wt, "rev-parse", "--abbrev-ref", "HEAD")

  const res = await mgr().rewindToCheckpoint(wt, TASK, 1)

  expect(read("a.txt")).toBe("a1\n")
  expect(read("b.txt")).toBe("b0\n")
  expect(read("keep/nested/deep.txt")).toBe("d1\n")
  expect(has("created-later.txt")).toBe(false)
  expect(has("newdir")).toBe(false)
  expect(read("node_modules/dep/index.js")).toBe("ignored work\n")
  expect(git(wt, "rev-parse", "HEAD")).toBe(headBefore)
  expect(git(wt, "rev-parse", "--abbrev-ref", "HEAD")).toBe(branchBefore)
  expect(git(wt, "diff", "--cached", "--name-only")).toBe("")
  expect((await mgr().takeCheckpoint(wt, TASK)).checkpoint.tree).toBe(res.target.tree)
  expect(res.undo).toMatchObject({ n: 3, kind: "undo" })
})

test("rewind checkpoints uncheckpointed work first, so a rewind of the rewind restores it", async () => {
  put("a.txt", "a1\n")
  await mgr().takeCheckpoint(wt, TASK)

  put("a.txt", "a-unsaved\n")
  put("scratch.txt", "unsaved\n")
  const rewound = await mgr().rewindToCheckpoint(wt, TASK, 1)
  expect(rewound.undo.n).toBe(2)
  expect(read("a.txt")).toBe("a1\n")
  expect(has("scratch.txt")).toBe(false)

  const back = await mgr().rewindToCheckpoint(wt, TASK, rewound.undo.n)
  expect(read("a.txt")).toBe("a-unsaved\n")
  expect(read("scratch.txt")).toBe("unsaved\n")
  expect(back.undo.n).toBe(4)
  expect(back.undo.tree).toBe(rewound.target.tree)
  expect(read("b.txt")).toBe("b0\n")
})

test("rewinding to a checkpoint that does not exist fails and leaves the tree alone", async () => {
  put("a.txt", "a1\n")
  await expect(mgr().rewindToCheckpoint(wt, TASK, 7)).rejects.toThrow(/^CHECKPOINT_NOT_FOUND:/)
  expect(read("a.txt")).toBe("a1\n")
  expect(await mgr().listCheckpoints(wt, TASK)).toEqual([])
})

test("retention keeps the newest N, numbering continues past the gap, and delete removes every ref", async () => {
  const deps: CheckpointDeps = {
    runGit: async (exec, args, opts) => {
      const r = await exec.run(["git", ...args], { cwd: opts.cwd, env: opts.env })
      return { stdout: r.stdout, stderr: r.stderr, exitCode: r.exitCode }
    },
  }
  const exec = new LocalExecHost()
  for (let i = 1; i <= 5; i++) {
    put("a.txt", `a${i}\n`)
    await takeCheckpoint(deps, exec, wt, TASK)
  }
  expect(await pruneCheckpoints(deps, exec, wt, TASK, 3)).toBe(2)
  expect((await listCheckpoints(deps, exec, wt, TASK)).map((c) => c.n)).toEqual([3, 4, 5])

  put("a.txt", "a6\n")
  const next = await takeCheckpoint(deps, exec, wt, TASK)
  expect(next.checkpoint.n).toBe(6)

  await takeCheckpoint(deps, exec, wt, "task-other")
  expect(await deleteTaskCheckpoints(deps, exec, repo, TASK)).toBe(4)
  expect(await listCheckpoints(deps, exec, repo, TASK)).toEqual([])
  expect((await listCheckpoints(deps, exec, repo, "task-other")).length).toBe(1)
})

test("take prunes automatically once past the retention ceiling", async () => {
  const deps: CheckpointDeps = {
    runGit: async (exec, args, opts) => {
      const r = await exec.run(["git", ...args], { cwd: opts.cwd, env: opts.env })
      return { stdout: r.stdout, stderr: r.stderr, exitCode: r.exitCode }
    },
  }
  const exec = new LocalExecHost()
  const head = git(wt, "rev-parse", "HEAD").trim()
  const seed = Array.from(
    { length: CHECKPOINT_RETENTION },
    (_, i) => `create refs/rove/checkpoints/${TASK}/${i + 1} ${head}\n`,
  )
  expect(spawnSync("git", ["update-ref", "--stdin"], { cwd: repo, input: seed.join("") }).status).toBe(0)
  put("a.txt", "over the ceiling\n")
  const res = await takeCheckpoint(deps, exec, wt, TASK)
  expect(res.checkpoint.n).toBe(CHECKPOINT_RETENTION + 1)
  const kept = (await listCheckpoints(deps, exec, wt, TASK)).map((c) => c.n)
  expect(kept.length).toBe(CHECKPOINT_RETENTION)
  expect(kept[0]).toBe(2)
})

test("a nested repository is reported as uncaptured and survives a rewind", async () => {
  const nested = path.join(wt, "vendor", "lib")
  fs.mkdirSync(nested, { recursive: true })
  git(nested, "init", "-q", ".")
  git(nested, "config", "user.email", "t@example.com")
  git(nested, "config", "user.name", "T")
  fs.writeFileSync(path.join(nested, "work.txt"), "uncommitted inside\n")
  git(nested, "add", "-A")
  git(nested, "commit", "-qm", "inner")
  fs.writeFileSync(path.join(nested, "work.txt"), "uncommitted inside, edited\n")

  const res = await mgr().takeCheckpoint(wt, TASK)
  expect(res.created && res.uncaptured).toEqual(["vendor/lib"])

  put("a.txt", "a1\n")
  await mgr().takeCheckpoint(wt, TASK)
  await mgr().rewindToCheckpoint(wt, TASK, 1)
  expect(read("vendor/lib/work.txt")).toBe("uncommitted inside, edited\n")
  expect(read("a.txt")).toBe("a0\n")
})

test("a new repository without a commit is skipped and named, and everything else is still captured", async () => {
  await mgr().takeCheckpoint(wt, TASK)
  for (const dir of ["fresh", 'odd "é" (x)/deep']) {
    put(`${dir}/x.txt`, "x\n")
    git(path.join(wt, dir), "init", "-q")
  }
  put("later.txt", "later\n")

  const taken = await mgr().takeCheckpoint(wt, TASK)

  expect(taken.created && [...taken.uncaptured].sort()).toEqual(["fresh", 'odd "é" (x)/deep'])
  expect(git(wt, "ls-tree", "--name-only", taken.checkpoint.commit)).toContain("later.txt")
  await mgr().rewindToCheckpoint(wt, TASK, 1)
  expect(has("later.txt")).toBe(false)
  expect(read("fresh/x.txt")).toBe("x\n")
})

test("a directory below the work tree root is refused, a symlink to the root is not", async () => {
  put("sub/x.txt", "x\n")
  await expect(mgr().takeCheckpoint(path.join(wt, "sub"), TASK)).rejects.toThrow(/^CHECKPOINT_REFUSED:.*not the root/)
  expect(await mgr().listCheckpoints(wt, TASK)).toEqual([])
  const link = path.join(tmpRoot, "link")
  fs.symlinkSync(wt, link)
  expect((await mgr().takeCheckpoint(link, TASK)).created).toBe(true)
})

test.each(["rebase-merge", "rebase-apply", "MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "BISECT_LOG"])(
  "take and rewind are refused while %s exists, leaving files alone",
  async (marker) => {
    await mgr().takeCheckpoint(wt, TASK)
    put("a.txt", "a1\n")
    fs.writeFileSync(path.resolve(wt, git(wt, "rev-parse", "--git-path", marker).trim()), "x\n")
    const refused = new RegExp(`^CHECKPOINT_REFUSED:.*in progress.*${marker}`)
    await expect(mgr().takeCheckpoint(wt, TASK)).rejects.toThrow(refused)
    await expect(mgr().rewindToCheckpoint(wt, TASK, 1)).rejects.toThrow(refused)
    expect(read("a.txt")).toBe("a1\n")
  },
)

test("unresolved conflicts with no operation marker are refused and stay in the index", async () => {
  put("a.txt", "theirs\n")
  git(wt, "stash", "push", "-q")
  put("a.txt", "ours\n")
  git(wt, "commit", "-qam", "ours")
  expect(spawnSync("git", ["stash", "apply"], { cwd: wt }).status).not.toBe(0)
  const unmerged = git(wt, "ls-files", "--unmerged")
  await expect(mgr().takeCheckpoint(wt, TASK)).rejects.toThrow(/^CHECKPOINT_REFUSED:.*unresolved/)
  expect(git(wt, "ls-files", "--unmerged")).toBe(unmerged)
})

test("leftover temp indexes are removed once old, and nothing else is", async () => {
  const gitDir = git(wt, "rev-parse", "--absolute-git-dir").trim()
  const leftover = path.join(gitDir, "rove-ckpt-index-1-dead")
  const own = path.join(gitDir, `rove-ckpt-index-${process.pid}-live`)
  for (const f of [leftover, own]) {
    fs.writeFileSync(f, "x")
    fs.utimesSync(f, new Date(0), new Date(0))
  }
  await mgr().takeCheckpoint(wt, TASK)
  expect(fs.existsSync(leftover)).toBe(true)
  await vi.waitFor(
    async () => {
      await removeStaleTempIndexes(new LocalExecHost(), gitDir, 0)
      expect(fs.existsSync(leftover)).toBe(false)
    },
    { timeout: 10_000, interval: 200 },
  )
  expect(fs.existsSync(own)).toBe(true)
  expect(fs.existsSync(path.join(gitDir, "HEAD"))).toBe(true)
})
