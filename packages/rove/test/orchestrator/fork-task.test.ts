import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { Orchestrator } from "@sma1lboy/rove-core/orchestrator/core.ts"
import { FORK_UNSUPPORTED_CODE } from "@sma1lboy/rove-core/orchestrator/errors.ts"
import { TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import { createWorkspaceRegistry } from "@sma1lboy/rove-core/orchestrator/workspace/index.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

const REPO_INIT = path.resolve(__dirname, "./fixtures/repo-init.sh")

const git = (cwd: string, ...args: string[]): string => {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" })
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`)
  return r.stdout.trim()
}

const copyEntries = async (entries: readonly string[], to: string): Promise<void> => {
  for (const entry of entries) {
    await fs.promises.cp(entry, path.join(to, path.basename(entry)), { recursive: true, verbatimSymlinks: true })
  }
}

let tmpRoot: string
let repo: string
let prevHome: string | undefined
let store: TaskIndexStore

function orchestratorWith(canClone: boolean, cloneEntries = copyEntries): Orchestrator {
  const worktrees = new GitWorktreeManager()
  const workspaces = createWorkspaceRegistry(worktrees, { probe: async () => canClone, cloneEntries })
  return new Orchestrator({ store, worktrees, workspaces })
}

beforeEach(async () => {
  prevHome = process.env.ROVE_HOME_DIR
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "rove-fork-task-"))
  const home = path.join(tmpRoot, "home")
  process.env.ROVE_HOME_DIR = home
  repo = path.join(tmpRoot, "repo")
  const r = spawnSync("bash", [REPO_INIT, repo], { encoding: "utf8" })
  if (r.status !== 0) throw new Error(`repo-init.sh failed: ${r.stderr}\n${r.stdout}`)
  fs.writeFileSync(path.join(repo, ".gitignore"), "node_modules/\n")
  git(repo, "add", ".gitignore")
  git(repo, "commit", "-q", "-m", "ignore node_modules")
  store = new TaskIndexStore({ homeDir: home })
  await store.load()
})

afterEach(() => {
  if (prevHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = prevHome
  fs.rmSync(tmpRoot, { recursive: true, force: true })
})

async function dirtyParent(orch: Orchestrator) {
  const parent = await orch.createTask({ repo, title: "parent work" })
  const dir = await orch.ensureWorktree(parent.id)
  fs.appendFileSync(path.join(dir, "README.md"), "edited, not committed\n")
  fs.writeFileSync(path.join(dir, "staged.txt"), "staged\n")
  git(dir, "add", "staged.txt")
  fs.writeFileSync(path.join(dir, "untracked.txt"), "untracked\n")
  fs.mkdirSync(path.join(dir, "node_modules/dep"), { recursive: true })
  fs.writeFileSync(path.join(dir, "node_modules/dep/index.js"), "module.exports = 1\n")
  return { parent, dir }
}

describe("fork with uncommitted state", () => {
  test("carries the edit, the staged file, the untracked file and the ignored dir; leaves the parent alone", async () => {
    const orch = orchestratorWith(true)
    const { parent, dir } = await dirtyParent(orch)
    const parentStatus = git(dir, "status", "--porcelain")

    const child = await orch.createTask({ repo, forkFrom: parent.id })

    expect(child.worktreePath).not.toBe("")
    expect(child.worktreePath).not.toBe(dir)
    expect(child.title).toBe("parent work (fork)")
    expect(child.workspace).toEqual({ backend: "cow-clone", ref: String(parent.id) })
    expect(fs.readFileSync(path.join(child.worktreePath, "README.md"), "utf8")).toContain("edited, not committed")
    expect(fs.readFileSync(path.join(child.worktreePath, "untracked.txt"), "utf8")).toBe("untracked\n")
    expect(fs.existsSync(path.join(child.worktreePath, "node_modules/dep/index.js"))).toBe(true)
    expect(git(child.worktreePath, "diff", "--cached", "--name-only")).toBe("staged.txt")
    expect(git(child.worktreePath, "status", "--porcelain")).toBe(parentStatus)

    expect(child.branch).not.toBe(parent.branch)
    expect(git(child.worktreePath, "rev-parse", "--abbrev-ref", "HEAD")).toBe(child.branch)
    expect(git(child.worktreePath, "rev-parse", "HEAD")).toBe(git(dir, "rev-parse", "HEAD"))
    expect(git(dir, "status", "--porcelain")).toBe(parentStatus)
    expect(git(dir, "rev-parse", "--abbrev-ref", "HEAD")).toBe(store.get(parent.id)?.branch)
  })

  test("a fork's own edits never reach the parent", async () => {
    const orch = orchestratorWith(true)
    const { parent, dir } = await dirtyParent(orch)
    const child = await orch.createTask({ repo, forkFrom: parent.id })

    fs.writeFileSync(path.join(child.worktreePath, "untracked.txt"), "changed in the fork\n")

    expect(fs.readFileSync(path.join(dir, "untracked.txt"), "utf8")).toBe("untracked\n")
    expect(store.get(parent.id)?.workspace).toBeUndefined()
  })

  test("a fork that vanished comes back as a plain worktree on its own branch, not a re-clone of the parent", async () => {
    const orch = orchestratorWith(true)
    const { parent } = await dirtyParent(orch)
    const child = await orch.createTask({ repo, forkFrom: parent.id })
    fs.rmSync(child.worktreePath, { recursive: true, force: true })

    const back = await orch.ensureWorktree(child.id)

    expect(git(back, "rev-parse", "--abbrev-ref", "HEAD")).toBe(child.branch)
    expect(fs.existsSync(path.join(back, "untracked.txt"))).toBe(false)
  })
})

describe("fork at a snapshot", () => {
  test("starts at that moment's commit and files, whatever the parent did since", async () => {
    const orch = orchestratorWith(false)
    const { parent, dir } = await dirtyParent(orch)
    fs.rmSync(path.join(dir, "node_modules"), { recursive: true })
    const head = git(dir, "rev-parse", "HEAD")
    const { checkpoint } = await orch.takeCheckpoint(parent.id)
    fs.writeFileSync(path.join(dir, "untracked.txt"), "changed later\n")
    fs.writeFileSync(path.join(dir, "later.txt"), "later\n")
    git(dir, "add", "-A")
    git(dir, "commit", "-qm", "later")
    fs.writeFileSync(path.join(dir, "README.md"), "edited later\n")
    const parentNow = [git(dir, "status", "--porcelain"), git(dir, "rev-parse", "HEAD")]

    const child = await orch.createTask({ repo, forkFrom: parent.id, forkAt: checkpoint.n })

    const at = (name: string) => path.join(child.worktreePath, name)
    expect(git(child.worktreePath, "rev-parse", "HEAD")).toBe(head)
    expect(git(child.worktreePath, "rev-parse", "--abbrev-ref", "HEAD")).toBe(child.branch)
    expect(child.branch).not.toBe(parent.branch)
    expect(fs.readFileSync(at("README.md"), "utf8")).toContain("edited, not committed")
    expect(fs.readFileSync(at("untracked.txt"), "utf8")).toBe("untracked\n")
    expect(fs.readFileSync(at("staged.txt"), "utf8")).toBe("staged\n")
    expect(fs.existsSync(at("later.txt"))).toBe(false)
    expect([git(dir, "status", "--porcelain"), git(dir, "rev-parse", "HEAD")]).toEqual(parentNow)
    expect(fs.readFileSync(path.join(dir, "untracked.txt"), "utf8")).toBe("changed later\n")
  })

  test("every byte, permission and staged version is as it was then", async () => {
    git(repo, "config", "core.autocrlf", "true")
    fs.writeFileSync(path.join(repo, ".gitattributes"), "*.id ident\n")
    fs.writeFileSync(path.join(repo, "gone.txt"), "in the commit only\n")
    fs.writeFileSync(path.join(repo, "lf.txt"), "one\ntwo\n")
    fs.writeFileSync(path.join(repo, "place"), "a file\n")
    git(repo, "add", "-A")
    git(repo, "commit", "-qm", "more")
    const orch = orchestratorWith(false)
    const parent = await orch.createTask({ repo, title: "exact" })
    const dir = await orch.ensureWorktree(parent.id)
    const put = (name: string, text: string, mode = 0o644) => {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true })
      fs.writeFileSync(path.join(dir, name), text)
      fs.chmodSync(path.join(dir, name), mode)
    }
    put("lf.txt", "one\ntwo\n")
    put("crlf.txt", "one\r\ntwo\r\n")
    put("secret/key", "k\r\n", 0o600)
    fs.chmodSync(path.join(dir, "secret"), 0o700)
    put("x.id", "$Id: kept as typed $\n")
    put("README.md", "staged\n")
    git(dir, "add", "README.md")
    put("README.md", "on disk\n", 0o755)
    fs.symlinkSync("lf.txt", path.join(dir, "link"))
    fs.rmSync(path.join(dir, "gone.txt"))
    fs.rmSync(path.join(dir, "place"))
    put("place/inside.txt", "now a folder\n")
    const { checkpoint } = await orch.takeCheckpoint(parent.id)

    const child = await orch.createTask({ repo, forkFrom: parent.id, forkAt: checkpoint.n })
    const look = (root: string) =>
      (fs.readdirSync(root, { recursive: true }) as string[])
        .filter((name) => name !== ".git")
        .sort()
        .map((name) => {
          const at = path.join(root, name)
          const stat = fs.lstatSync(at)
          const text = stat.isSymbolicLink() ? fs.readlinkSync(at) : stat.isFile() ? fs.readFileSync(at, "latin1") : ""
          return [name, stat.isSymbolicLink() ? "link" : (stat.mode & 0o7777).toString(8), text]
        })
    expect(look(child.worktreePath)).toEqual(look(dir))
    expect(git(child.worktreePath, "ls-files", "-s")).toBe(git(dir, "ls-files", "-s"))
    const gitDir = git(child.worktreePath, "rev-parse", "--absolute-git-dir")
    expect(fs.readdirSync(gitDir).filter((name) => name.startsWith("rove-"))).toEqual([])
  })

  test("a turn that only commits, stages or changes a permission still gets a snapshot of its own", async () => {
    const orch = orchestratorWith(false)
    const { parent, dir } = await dirtyParent(orch)
    const snap = async () => (await orch.takeCheckpoint(parent.id)).checkpoint.n
    const forked = async (n: number) => {
      const { worktreePath } = await orch.createTask({ repo, forkFrom: parent.id, forkAt: n })
      const mode = fs.statSync(path.join(worktreePath, "untracked.txt")).mode & 0o777
      return [git(worktreePath, "rev-parse", "HEAD"), git(worktreePath, "status", "--porcelain"), mode]
    }
    const now = () => [
      git(dir, "rev-parse", "HEAD"),
      git(dir, "status", "--porcelain"),
      fs.statSync(path.join(dir, "untracked.txt")).mode & 0o777,
    ]
    const first = await snap()
    expect(await snap()).toBe(first)
    for (const step of [
      () => fs.chmodSync(path.join(dir, "untracked.txt"), 0o600),
      () => git(dir, "add", "-A"),
      () => git(dir, "commit", "-qm", "only a commit"),
    ]) {
      step()
      expect(await forked(await snap())).toEqual(now())
    }
  }, 30_000)

  test("a name that only changed case, a link that became a folder and a file that became a link keep their files", async () => {
    fs.writeFileSync(path.join(repo, "Notes.md"), "notes\n")
    fs.mkdirSync(path.join(repo, "real"))
    fs.writeFileSync(path.join(repo, "real/x.txt"), "x\n")
    fs.symlinkSync("real", path.join(repo, "place"))
    fs.writeFileSync(path.join(repo, "l"), "real/x.txt")
    git(repo, "add", "-A")
    git(repo, "commit", "-qm", "more")
    const orch = orchestratorWith(false)
    const parent = await orch.createTask({ repo, title: "names" })
    const dir = await orch.ensureWorktree(parent.id)
    git(dir, "mv", "-f", "Notes.md", "notes.md")
    fs.rmSync(path.join(dir, "l"))
    fs.symlinkSync("real/x.txt", path.join(dir, "l"))
    fs.rmSync(path.join(dir, "place"))
    fs.mkdirSync(path.join(dir, "place"))
    fs.writeFileSync(path.join(dir, "place/x.txt"), "x\n")
    const { checkpoint } = await orch.takeCheckpoint(parent.id)

    const child = await orch.createTask({ repo, forkFrom: parent.id, forkAt: checkpoint.n })
    const names = (root: string) => (fs.readdirSync(root, { recursive: true }) as string[]).filter((n) => n !== ".git")
    expect(names(child.worktreePath).sort()).toEqual(names(dir).sort())
    expect(fs.lstatSync(path.join(child.worktreePath, "place")).isDirectory()).toBe(true)
    expect(fs.lstatSync(path.join(child.worktreePath, "l")).isSymbolicLink()).toBe(true)
    expect(git(child.worktreePath, "status", "--porcelain")).toBe(git(dir, "status", "--porcelain"))
  })

  test("a folder session on the worktree forks into a worktree of the same project", async () => {
    const orch = orchestratorWith(false)
    const { parent, dir } = await dirtyParent(orch)
    fs.mkdirSync(path.join(dir, "sub"))
    fs.writeFileSync(path.join(dir, "sub/s.txt"), "s\n")
    const second = await orch.openDirectoryTask({ dir: path.join(dir, "sub") })
    const { checkpoint } = await orch.takeCheckpoint(second.id)

    const child = await orch.createTask({ repo, forkFrom: second.id, forkAt: checkpoint.n })
    expect([child.repo, child.cwdSubpath]).toEqual([parent.repo, "sub"])
    expect(fs.readFileSync(path.join(child.worktreePath, "sub/s.txt"), "utf8")).toBe("s\n")
  })

  test("a snapshot that is gone, or whose files cannot be written, leaves no worktree, branch or row", async () => {
    const orch = orchestratorWith(false)
    const { parent } = await dirtyParent(orch)
    const { checkpoint } = await orch.takeCheckpoint(parent.id)
    const rows = store.list().length
    const branches = git(repo, "branch", "--list")
    const worktrees = git(repo, "worktree", "list")
    const left = () => [store.list().length, git(repo, "branch", "--list"), git(repo, "worktree", "list")]

    await expect(orch.createTask({ repo, forkFrom: parent.id, forkAt: 99 })).rejects.toThrow("CHECKPOINT_NOT_FOUND")
    expect(left()).toEqual([rows, branches, worktrees])

    vi.spyOn(GitWorktreeManager.prototype, "layOut").mockRejectedValueOnce(new Error("disk full"))
    await expect(orch.createTask({ repo, forkFrom: parent.id, forkAt: checkpoint.n })).rejects.toThrow("disk full")
    expect(left()).toEqual([rows, branches, worktrees])
  })
})

describe("fork refusals", () => {
  test("a volume that cannot clone refuses before anything is created", async () => {
    const orch = orchestratorWith(false)
    const { parent, dir } = await dirtyParent(orch)
    const rows = store.list().length
    const branches = git(repo, "branch", "--list")

    await expect(orch.createTask({ repo, forkFrom: parent.id })).rejects.toThrow(FORK_UNSUPPORTED_CODE)

    expect(store.list()).toHaveLength(rows)
    expect(git(repo, "branch", "--list")).toBe(branches)
    expect(git(dir, "status", "--porcelain")).toContain("untracked.txt")
  })

  test("a clone that dies after the worktree was added leaves no worktree, branch or row, and the name is reusable", async () => {
    let fail = true
    const orch = orchestratorWith(true, async (entries, to) => {
      if (fail) throw new Error("cloning the worktree failed: disk full")
      await copyEntries(entries, to)
    })
    const { parent, dir } = await dirtyParent(orch)
    const rows = store.list().length
    const branches = git(repo, "branch", "--list")
    const worktrees = git(repo, "worktree", "list")

    await expect(orch.createTask({ repo, forkFrom: parent.id })).rejects.toThrow("disk full")

    expect(store.list()).toHaveLength(rows)
    expect(git(repo, "branch", "--list")).toBe(branches)
    expect(git(repo, "worktree", "list")).toBe(worktrees)
    expect(fs.readdirSync(path.dirname(dir))).toEqual([path.basename(dir)])

    fail = false
    const retry = await orch.createTask({ repo, forkFrom: parent.id })
    expect(fs.existsSync(path.join(retry.worktreePath, "untracked.txt"))).toBe(true)
  })

  test("a plain enter that wins the race against the clone fails the fork instead of silently dropping the edits", async () => {
    const orch = orchestratorWith(true)
    const { parent, dir } = await dirtyParent(orch)
    const rows = store.list().length
    const branches = git(repo, "branch", "--list")
    const unsubscribe = store.subscribe((tasks) => {
      const child = tasks.find((t) => t.workspace?.backend === "cow-clone")
      if (child) void orch.ensureWorktree(child.id).catch(() => {})
    })

    await expect(orch.createTask({ repo, forkFrom: parent.id })).rejects.toThrow(FORK_UNSUPPORTED_CODE)
    unsubscribe()

    expect(store.list()).toHaveLength(rows)
    expect(git(repo, "branch", "--list")).toBe(branches)
    expect(fs.readdirSync(path.dirname(dir))).toEqual([path.basename(dir)])
  })

  test("a session in the project's checkout has no Rove worktree to clone", async () => {
    const orch = orchestratorWith(true)
    const checkout = await orch.openDirectoryTask({ dir: repo })

    await expect(orch.createTask({ repo, forkFrom: checkout.id })).rejects.toThrow(FORK_UNSUPPORTED_CODE)
  })

  test("a multi-repo task cannot be forked", async () => {
    const orch = orchestratorWith(true)
    const other = path.join(tmpRoot, "other")
    const r = spawnSync("bash", [REPO_INIT, other], { encoding: "utf8" })
    expect(r.status).toBe(0)
    const parent = await orch.createTask({ repo, extraRepos: [{ repo: other }] })

    await expect(orch.createTask({ repo, forkFrom: parent.id })).rejects.toThrow(FORK_UNSUPPORTED_CODE)
  })
})
