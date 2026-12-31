import { execFileSync } from "node:child_process"
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { LocalExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { CowCloneBackend } from "@sma1lboy/rove-core/orchestrator/workspace/cow-clone.ts"
import { GitWorktreeBackend } from "@sma1lboy/rove-core/orchestrator/workspace/git-worktree.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import {
  WORKTREE_POOL_SIZE_ENV,
  WorktreePool,
  drainWorktreePool,
} from "@sma1lboy/rove-core/orchestrator/worktree/pool.ts"
import type { SalvageRecord } from "@sma1lboy/rove-core/orchestrator/worktree/salvage.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

let root: string
let repo: string
let session: string
let neighbour: string
let commit: string

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim()

function detached(at: string): string {
  git(repo, "worktree", "add", "-q", "--detach", at)
  writeFileSync(join(at, "work"), at)
  git(at, "add", ".")
  git(at, "commit", "-qm", "work")
  return git(at, "rev-parse", "HEAD")
}
const listed = () =>
  git(repo, "worktree", "list", "--porcelain")
    .split("\n")
    .filter((line) => line.startsWith("worktree "))
    .map((line) => line.slice(9))

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "rove-neighbours-")))
  vi.stubEnv("ROVE_HOME_DIR", root)
  repo = join(root, "repo")
  mkdirSync(repo)
  git(repo, "init", "-q", "-b", "main")
  git(repo, "commit", "-q", "--allow-empty", "-m", "init")
  session = join(root, "session")
  git(repo, "worktree", "add", "-q", "-b", "session", session)
  mkdirSync(join(root, "disk"))
  neighbour = join(root, "disk/neighbour")
  commit = detached(neighbour)
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

async function whileAway(act: () => Promise<unknown>): Promise<void> {
  renameSync(join(root, "disk"), join(root, "unplugged"))
  await act()
  renameSync(join(root, "unplugged"), join(root, "disk"))
  git(repo, "gc", "-q", "--prune=now")
  expect(git(neighbour, "status", "--short", "--branch")).toBe("## HEAD (no branch)")
  expect(git(neighbour, "rev-parse", "HEAD")).toBe(commit)
  expect(listed()).toContain(neighbour)
}

describe("a neighbour whose folder is away keeps its place and its commits", () => {
  it.each([
    ["is removed", {}],
    ["is removed by force", { force: true }],
    ["is removed with its branch", { deleteBranch: true, branch: "session" }],
  ])("when a session %s", async (_, opts) => {
    await whileAway(() => new GitWorktreeManager().remove(session, { repo, ...opts }))
    expect(existsSync(session)).toBe(false)
    expect(listed()).toEqual([repo, neighbour])
  })

  it("when a session whose own folder is missing is removed, or made again", async () => {
    const manager = new GitWorktreeManager()
    rmSync(session, { recursive: true })
    await whileAway(() => manager.remove(session, { repo }))
    expect(listed()).toEqual([repo, neighbour])

    await manager.create(repo, "again", session)
    rmSync(session, { recursive: true })
    await whileAway(async () => {
      await manager.forgetMissing(repo, session)
      await manager.create(repo, "again", join(root, "elsewhere"))
    })
    expect(listed()).toEqual([repo, neighbour, join(root, "elsewhere")])
  })

  it("when spare worktrees are thrown away, or a copy fails half-way", async () => {
    vi.stubEnv(WORKTREE_POOL_SIZE_ENV, "1")
    const pool = new WorktreePool()
    pool.refill(repo)
    await pool.idle()
    expect(listed().length).toBeGreaterThan(3)
    await whileAway(drainWorktreePool)
    expect(listed()).toEqual([repo, neighbour, session])

    const copy = new CowCloneBackend(new GitWorktreeBackend(new GitWorktreeManager()), {
      probe: async () => true,
      cloneEntries: async () => {
        throw new Error("disk full")
      },
    })
    const spec = { repo, slug: "copy", branch: "copy", forkFrom: session }
    await whileAway(() => expect(copy.materialize(spec as never)).rejects.toThrow("disk full"))
    expect(listed()).toEqual([repo, neighbour, session])
  })
})

describe("a session's own missing folder", () => {
  it("leaves the list, its detached commits are saved first, and links in the path do not matter", async () => {
    symlinkSync(root, `${root}-link`)
    const own = join(root, "own")
    const head = detached(own)
    rmSync(own, { recursive: true })
    const saved: (SalvageRecord | null)[] = []
    await new GitWorktreeManager().remove(join(`${root}-link`, "own"), { repo, onSalvage: (one) => saved.push(one) })
    rmSync(`${root}-link`)
    expect(listed()).toEqual([repo, neighbour, session])
    expect(saved).toMatchObject([{ commit: head }])
    expect(git(repo, "rev-parse", saved[0]?.ref ?? "")).toBe(head)
  })

  it("can be made again where an empty folder stands in its place, and foreign files there stay", async () => {
    const manager = new GitWorktreeManager()
    rmSync(session, { recursive: true })
    mkdirSync(session)
    await manager.forgetMissing(repo, session)
    await manager.create(repo, "session", session)
    expect(git(session, "branch", "--show-current")).toBe("session")

    rmSync(session, { recursive: true })
    mkdirSync(session)
    writeFileSync(join(session, "mine"), "keep")
    await manager.forgetMissing(repo, session)
    expect(readFileSync(join(session, "mine"), "utf8")).toBe("keep")
  })

  it("that is still there is not touched", async () => {
    await new GitWorktreeManager().forgetMissing(repo, neighbour)
    expect(git(neighbour, "rev-parse", "HEAD")).toBe(commit)
    expect(listed()).toContain(neighbour)
  })
})

it("locked worktrees stay on the list, the neighbour's and the session's own", async () => {
  const manager = new GitWorktreeManager()
  git(repo, "worktree", "lock", neighbour)
  await whileAway(() => manager.remove(session, { repo }))
  git(repo, "worktree", "unlock", neighbour)
  const own = join(root, "own")
  detached(own)
  git(repo, "worktree", "lock", own)
  rmSync(own, { recursive: true })
  await whileAway(() => manager.forgetMissing(repo, own))
  expect(listed()).toContain(own)
})

it("a git without `worktree remove` leaves the entries alone, and a forced removal still removes the folder", async () => {
  const local = new LocalExecHost()
  const old = Object.create(local, {
    run: {
      value: (argv: readonly string[], opts?: object) =>
        argv.includes("worktree") && (argv.includes("remove") || argv.includes("move"))
          ? Promise.resolve({ stdout: "", stderr: "usage: git worktree add", exitCode: 129 })
          : local.run(argv, opts),
    },
  }) as LocalExecHost
  const manager = new GitWorktreeManager({ execForRepo: () => old, execForPath: () => old } as never)
  await whileAway(() => manager.remove(session, { repo, force: true }))
  expect(existsSync(session)).toBe(false)
})

it("nothing in Rove prunes the worktrees of a whole repository", () => {
  const src = fileURLToPath(new URL("../../../", import.meta.url))
  const files = execFileSync("git", ["ls-files", "--", "*/src/*"], { cwd: src, encoding: "utf8", maxBuffer: 2 ** 26 })
  const pruning = files
    .split("\n")
    .filter((file) => /\.(?:[mc]?[jt]sx?|sh)$/.test(file) && existsSync(join(src, file)))
    .filter((file) => /worktree["'`,\s]+prune\b/.test(readFileSync(join(src, file), "utf8")))
  expect(pruning).toEqual([])
})
