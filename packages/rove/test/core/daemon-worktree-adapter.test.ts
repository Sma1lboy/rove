import { execFileSync } from "node:child_process"
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { addSavedRepo } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import {
  listUnreadableWorktreesAdapter,
  listWorktreeProjectsAdapter,
  removeWorktreeAdapter,
} from "../../src/core/daemon-worktree-adapter.ts"

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Rove Test",
      GIT_AUTHOR_EMAIL: "rove@example.com",
      GIT_COMMITTER_NAME: "Rove Test",
      GIT_COMMITTER_EMAIL: "rove@example.com",
    },
  })

describe("daemon worktree adapter", () => {
  let root: string
  let repo: string
  let worktree: string
  let previousHome: string | undefined

  beforeEach(async () => {
    previousHome = process.env.ROVE_HOME_DIR
    root = await realpath(await mkdtemp(join(tmpdir(), "rove-daemon-worktrees-")))
    process.env.ROVE_HOME_DIR = join(root, "home")
    repo = join(root, "repo")
    worktree = join(root, "feature")
    await mkdir(repo)
    await writeFile(join(repo, "README.md"), "fixture\n")
    git(repo, "init", "-b", "main")
    git(repo, "add", "README.md")
    git(repo, "commit", "-m", "fixture")
    git(repo, "worktree", "add", "-b", "feature/demo", worktree)
    addSavedRepo(repo)
  })

  afterEach(async () => {
    if (previousHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
    else process.env.ROVE_HOME_DIR = previousHome
    await rm(root, { recursive: true, force: true })
  })

  it("lists saved local projects with worktree audit metadata", async () => {
    const projects = await listWorktreeProjectsAdapter(false)
    expect(projects).toHaveLength(1)
    expect(projects[0]?.repo).toBe(repo)
    const row = projects[0]?.worktrees.find((entry) => entry.branch === "feature/demo")
    expect(row).toEqual(expect.objectContaining({ branch: "feature/demo", repo }))
    expect(row?.path.endsWith("/feature")).toBe(true)
  })

  it("reports a repo with no unreadable worktrees as empty", async () => {
    expect(await listUnreadableWorktreesAdapter(repo)).toEqual([])
  })

  it("removes a worktree and surfaces a failed audit as a rejection", async () => {
    expect(await removeWorktreeAdapter(worktree, false)).toBeNull()

    await mkdir(join(root, "not-a-repo"))
    addSavedRepo(join(root, "not-a-repo"), { skipGate: true })
    await expect(listWorktreeProjectsAdapter(true)).rejects.toThrow()
  })
})
