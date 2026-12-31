import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { landTaskWithCleanup } from "@sma1lboy/rove-core/orchestrator/land.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import type { SalvageRecord } from "@sma1lboy/rove-core/orchestrator/worktree/salvage.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

vi.setConfig({ testTimeout: 30_000 })

let root: string
let repo: string
let wt: string
const manager = new GitWorktreeManager()

const run = (cwd: string, ...args: string[]) => spawnSync("git", args, { cwd, encoding: "utf8" })
const git = (cwd: string, ...args: string[]) => {
  const r = run(cwd, ...args)
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`)
  return r.stdout.trim()
}
const put = (name: string, text = `${name}\n`, dir = wt) => {
  fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true })
  fs.writeFileSync(path.join(dir, name), text)
}
const commit = (name: string, text?: string, dir = wt) => {
  put(name, text, dir)
  git(dir, "add", "-A")
  git(dir, "commit", "-qm", name)
  return git(dir, "rev-parse", "HEAD")
}
const lasting = (id: string) =>
  git(repo, "for-each-ref", "--format=%(refname)", `--contains=${id}`).replace(/refs\/rove\/checkpoints\/\S+\s*/g, "")
const remove = async (force = false, opts = {}) => {
  const salvaged: SalvageRecord[] = []
  const lost: string[] = []
  await manager.remove(wt, {
    force,
    onSalvage: (record) => record && salvaged.push(record),
    onLost: ({ names, reason }) => fs.existsSync(wt) && lost.push(...names, reason ?? ""),
    ...opts,
  })
  expect(fs.existsSync(wt)).toBe(false)
  return { ref: salvaged[0]?.ref ?? "none", uncaptured: salvaged[0]?.uncaptured, lost }
}
const conflict = () => {
  commit("a.txt", "mine\n")
  commit("a.txt", "theirs\n", repo)
}
const detach = () => git(wt, "checkout", "-q", "--detach")
const withoutDisk = () => {
  put(
    "git",
    `#!/bin/sh\ncase " $* " in *" add "*|*" commit-tree "*) echo "fatal: No space left on device" >&2; exit 128; esac
PATH="${process.env.PATH}" exec git "$@"\n`,
    path.join(root, "bin"),
  )
  fs.chmodSync(path.join(root, "bin", "git"), 0o755)
  vi.stubEnv("PATH", `${path.join(root, "bin")}:${process.env.PATH}`)
}

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "rove-keeps-")))
  vi.stubEnv("HOME", root)
  vi.stubEnv("GIT_EDITOR", "true")
  repo = path.join(root, "repo")
  wt = path.join(root, "wt")
  fs.mkdirSync(repo)
  git(repo, "init", "-q", "-b", "main")
  git(repo, "config", "user.email", "t@example.com")
  git(repo, "config", "user.name", "T")
  commit(".gitignore", ".env\nscratch/\nkeep\\ \n", repo)
  commit("a.txt", "base\n", repo)
  git(repo, "worktree", "add", "-q", wt, "-b", "topic")
})

afterEach(() => {
  vi.unstubAllEnvs()
  spawnSync("chmod", ["-R", "u+rwX", root])
  fs.rmSync(root, { recursive: true, force: true })
})

const holding: Record<string, () => string[]> = {
  "a detached HEAD": () => {
    detach()
    return [commit("n")]
  },
  "a detached HEAD that was left again": () => {
    detach()
    const made = commit("n")
    git(wt, "checkout", "-q", "topic")
    return [made]
  },
  "a rebase stopped at edit": () => {
    commit("n")
    git(wt, "-c", "sequence.editor=sed -i.bak s/^pick/edit/", "rebase", "-i", "HEAD~1")
    return [commit("one"), commit("two")]
  },
  "a bisect": () => {
    for (const name of ["1", "2", "3"]) commit(name)
    git(wt, "bisect", "start", "HEAD", "main")
    return [commit("n")]
  },
  "a shallow clone": () => {
    const clone = path.join(root, "clone")
    git(root, "clone", "-q", "--depth=1", `file://${repo}`, clone)
    git(clone, "worktree", "add", "-q", "--detach", path.join(root, "wt2"))
    git(clone, "config", "user.email", "t@example.com")
    git(clone, "config", "user.name", "T")
    repo = clone
    wt = path.join(root, "wt2")
    return [commit("n")]
  },
}
for (const [what, make] of Object.entries(holding))
  for (const force of [false, true])
    test(`commits that only ${what} holds are in the reported snapshot (force: ${force})`, async () => {
      const made = make()
      const { ref, lost } = await remove(force)
      for (const id of made) expect(lasting(id)).toContain(ref)
      expect(lost).toEqual([])
    })

for (const [name, start] of Object.entries({
  rebase: () => run(wt, "rebase", "main"),
  "cherry-pick": () => run(wt, "cherry-pick", "main"),
  merge: () => run(wt, "merge", "main"),
}))
  test(`a ${name} stopped at a conflict is refused, and forcing keeps its commits and the conflicted file`, async () => {
    conflict()
    detach()
    const made = commit("n")
    start()
    await expect(remove()).rejects.toThrow(/DIRTY_WORKTREE.*a\.txt/)
    const conflicted = fs.readFileSync(path.join(wt, "a.txt"), "utf8")
    const { ref } = await remove(true)
    expect(lasting(made)).toContain(ref)
    expect(git(repo, "show", `${ref}:a.txt`)).toBe(conflicted.trim())
  })

test("the changes a stopped rebase put aside are in the snapshot", async () => {
  conflict()
  put(".gitignore", "aside\n")
  run(wt, "rebase", "--autostash", "main")
  const { ref } = await remove(true)
  expect(git(repo, "log", "-p", "-m", "--format=", ref)).toContain("+aside")
})

test("a stash made in the worktree belongs to the repository and survives", async () => {
  put("a.txt", "stashed\n")
  git(wt, "stash")
  await remove()
  expect(git(repo, "show", "stash@{0}:a.txt")).toBe("stashed")
})

test("new files are found whatever status.showUntrackedFiles says", async () => {
  git(repo, "config", "status.showUntrackedFiles", "no")
  put("new.txt")
  await expect(remove()).rejects.toThrow(/DIRTY_WORKTREE.*new\.txt/)
  const { ref } = await remove(true)
  expect(git(repo, "show", `${ref}:new.txt`)).toBe("new.txt")
})

test("an edit git was told not to look at is refused, and forcing keeps it", async () => {
  git(wt, "update-index", "--skip-worktree", "a.txt")
  put("a.txt", "edited\n")
  await expect(remove()).rejects.toThrow(/DIRTY_WORKTREE.*a\.txt/)
  expect(git(repo, "show", `${(await remove(true)).ref}:a.txt`)).toBe("edited")
})

test("the last commit of a worktree whose folder is gone already is kept", async () => {
  detach()
  const made = commit("n")
  fs.rmSync(wt, { recursive: true })
  const { ref } = await remove(false, { repo })
  expect(lasting(made).trim()).toBe(ref)
})

test("questions asked at the same moment each see the whole worktree", async () => {
  for (let i = 0; i < 40; i++) put(`f${i}`)
  const ask = Array.from({ length: 6 }, () => manager.lossOnRemoval(wt))
  expect(await Promise.all(ask)).toEqual(ask.map(() => null))
})

test("a snapshot needs no git identity", async () => {
  git(repo, "config", "--unset", "user.email")
  git(repo, "config", "user.useConfigOnly", "true")
  put("new.txt")
  const { ref } = await remove(true)
  expect(git(repo, "show", `${ref}:new.txt`)).toBe("new.txt")
})

test("an ignored folder git cannot add is named, and the other ignored files are kept", async () => {
  for (const name of [".env", "scratch/b", "keep "]) put(name)
  git(root, "init", "-q", path.join(wt, "scratch/fresh"))
  await expect(remove()).rejects.toThrow(/keep .*; no snapshot can hold these.*scratch\/fresh/)
  const { ref, uncaptured, lost } = await remove(true)
  for (const name of [".env", "scratch/b", "keep "]) expect(git(repo, "show", `${ref}:${name}`)).toBe(name.trim())
  expect(uncaptured).toEqual(["scratch/fresh"])
  expect(lost).toContain("scratch/fresh")
})

test("on a full disk a removal is refused with the reason, and forcing names what goes before it goes", async () => {
  detach()
  commit("n")
  withoutDisk()
  await expect(remove()).rejects.toThrow(/DIRTY_WORKTREE.*commit \w+ n \(fatal: No space left on device\)/)
  put("new.txt")
  await expect(remove()).rejects.toThrow(/new\.txt.*No space left on device/)
  const { ref, lost } = await remove(true)
  expect(ref).toBe("none")
  expect(lost.join()).toMatch(/new\.txt,commit \w+ n,.*No space left/)
})

test.skipIf(process.getuid?.() === 0)("a read-only object database is told the same way", async () => {
  put("new.txt")
  spawnSync("chmod", ["-R", "a-w", path.join(repo, ".git", "objects")])
  await expect(remove()).rejects.toThrow(/no snapshot can hold these.*new\.txt.*permission/i)
  expect((await remove(true)).lost).toContain("new.txt")
})

test.skipIf(process.platform === "win32")("the same work is found where only git brings a shell", async () => {
  detach()
  const made = commit("n")
  git(wt, "update-index", "--skip-worktree", "a.txt")
  put("a.txt", "edited\n")
  const tools = path.join(root, "tools")
  fs.mkdirSync(tools)
  for (const name of ["git", "du", "rm", "find", "grep", "cat", "cp"]) {
    const found = (process.env.PATH ?? "").split(path.delimiter).find((dir) => fs.existsSync(path.join(dir, name)))
    fs.symlinkSync(path.join(found ?? "", name), path.join(tools, name))
  }
  vi.stubEnv("PATH", tools)
  await expect(remove()).rejects.toThrow(/DIRTY_WORKTREE.*a\.txt/)
  const { ref } = await remove(true)
  expect(git(repo, "show", `${ref}:a.txt`)).toBe("edited")
  expect(lasting(made)).toContain(ref)
})

test("a locked worktree is refused before anything is touched, forced or not", async () => {
  detach()
  commit("n")
  git(repo, "worktree", "lock", wt)
  for (const force of [false, true]) await expect(remove(force)).rejects.toThrow(/git worktree unlock/)
  expect(git(repo, "for-each-ref", "refs/rove")).toBe("")
})

test("a worktree of a repository without a commit is kept in a snapshot", async () => {
  repo = path.join(root, "empty")
  wt = path.join(root, "wt-empty")
  git(root, "init", "-q", repo)
  git(repo, "worktree", "add", "-q", "--orphan", "-b", "first", wt)
  put("new.txt")
  const { ref } = await remove(true)
  expect(git(repo, "show", `${ref}:new.txt`)).toBe("new.txt")
})

test("forcing the deletion of a branch reports where its commits are kept, checkpoint or not", async () => {
  const made = commit("n")
  git(repo, "update-ref", "refs/rove/checkpoints/t/1", made)
  const anchors: SalvageRecord[] = []
  await remove(true, { deleteBranch: true, onAnchor: (record: SalvageRecord) => anchors.push(record) })
  expect(lasting(made).trim()).toBe(anchors[0]?.ref)
})

test("a branch another worktree has checked out stays", async () => {
  git(repo, "worktree", "add", "-q", "-f", path.join(root, "wt2"), "topic")
  const made = commit("n")
  await remove(true, { deleteBranch: true })
  expect(lasting(made)).toContain("refs/heads/topic")
})

test("a squash landing keeps the branch's own commits and the detached ones, and answers with both refs", async () => {
  const first = commit("n")
  git(repo, "update-ref", "refs/rove/checkpoints/t/1", first)
  detach()
  const loose = commit("m")
  const task = { id: "t", kind: "task", repo, title: "t", branch: "topic", worktreePath: wt, status: "backlog" }
  const landed = await landTaskWithCleanup(
    task as unknown as Task,
    { strategy: "squash", deleteBranch: true },
    { worktrees: manager, clearWorktreePath: async () => {} },
  )
  expect(lasting(loose).trim()).toBe(landed.worktree?.salvaged?.ref)
  expect(lasting(first)).toContain("refs/rove/salvage/")
})

const submodule = () => {
  const lib = path.join(root, "lib")
  git(root, "clone", "-q", repo, lib)
  git(wt, "-c", "protocol.file.allow=always", "submodule", "add", "-q", lib, "vendor/lib")
  git(wt, "commit", "-qm", "submodule")
  const sub = path.join(wt, "vendor/lib")
  git(sub, "config", "user.email", "t@example.com")
  git(sub, "config", "user.name", "T")
  return sub
}

test("a worktree with a clean submodule is removed without forcing", async () => {
  submodule()
  await remove()
  expect(git(repo, "worktree", "list")).not.toContain(wt)
})

const inSubmodule: Record<string, [RegExp, (sub: string) => unknown]> = {
  "a changed file": [/new\.txt/, (sub) => put("new.txt", "x", sub)],
  "an ignored file": [/\.env/, (sub) => put(".env", "x", sub)],
  "a commit on a branch": [/commit \w+ n/, (sub) => commit("n", "x", sub)],
  "a commit on a detached HEAD": [
    /commit \w+ n/,
    (sub) => {
      git(sub, "checkout", "-q", "--detach")
      commit("n", "x", sub)
    },
  ],
  "a commit left on no branch": [
    /commit \w+ n/,
    (sub) => {
      git(sub, "checkout", "-q", "--detach")
      commit("n", "x", sub)
      git(sub, "checkout", "-q", "main")
    },
  ],
  "a stash": [
    /stash/,
    (sub) => {
      put("a.txt", "x", sub)
      git(sub, "stash")
    },
  ],
}
for (const [what, [named, make]] of Object.entries(inSubmodule))
  test(`a submodule with ${what} is refused by name, and forcing names it before it goes`, async () => {
    make(submodule())
    run(wt, "commit", "-qam", "bump")
    await expect(remove()).rejects.toThrow(/DIRTY_WORKTREE.*vendor\/lib \(/)
    const { lost } = await remove(true)
    expect(lost.join()).toMatch(/vendor\/lib \(/)
    expect(lost.join()).toMatch(named)
  })
