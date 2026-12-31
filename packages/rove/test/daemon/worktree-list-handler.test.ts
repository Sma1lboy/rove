import { execSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { addSavedRepo } from "@sma1lboy/rove-core/state/repos/repos.ts"
import {
  type DaemonHandlerContext,
  createDaemonHandlerRegistry,
  dispatchDaemonRequest,
} from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { daemonRuntime } from "../../src/core/daemon-runtime.ts"

const NOT_A_ROVE_WORKTREE = "NOT_A_ROVE_WORKTREE"

const gitEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@t",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@t",
}

const FAKE_CTX = { runtime: daemonRuntime } as DaemonHandlerContext

function dispatch(name: string, payload: unknown): Promise<unknown> {
  return dispatchDaemonRequest(createDaemonHandlerRegistry(), name, payload, FAKE_CTX)
}

let root: string
let repo: string
let prevHome: string | undefined

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "rove-wt-list-")))
  prevHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = root
  repo = join(root, "repo")
  mkdirSync(repo)
  execSync("git init -q -b main && git commit -q --allow-empty -m init", { cwd: repo, env: gitEnv })
  addSavedRepo(repo)
})

afterEach(() => {
  if (prevHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = prevHome
  rmSync(root, { recursive: true, force: true })
})

describe("worktree.list", () => {
  it("lists a saved repo's worktrees with roveManaged/dirty/createdAtMs/branchOnRemote", async () => {
    const wt = join(root, "adhoc-worktree")
    execSync(`git worktree add -b feature/demo ${JSON.stringify(wt)}`, { cwd: repo, env: gitEnv })

    const result = (await dispatch("worktree.list", {})) as {
      projects: Array<{ repo: string; worktrees: Array<Record<string, unknown>> }>
    }

    const project = result.projects.find((p) => p.repo === repo)
    expect(project).toBeDefined()
    expect(project?.worktrees).toHaveLength(1)
    const row = project?.worktrees[0]
    expect(row?.branch).toBe("feature/demo")
    expect(row?.roveManaged).toBe(false)
    expect(row?.dirty).toBe(false)
    expect(typeof row?.createdAtMs).toBe("number")
    expect(row?.createdAtMs as number).toBeGreaterThan(0)
    expect(row?.branchOnRemote).toBeNull()
  })
})

describe("worktree.remove", () => {
  it("refuses a dirty worktree, then removes it once force is set — the same gate as GitWorktreeManager.remove", async () => {
    const wt = join(root, "dirty-worktree")
    execSync(`git worktree add -b feature/dirty ${JSON.stringify(wt)}`, { cwd: repo, env: gitEnv })
    writeFileSync(join(wt, "untracked.txt"), "uncommitted")

    await expect(dispatch("worktree.remove", { path: wt })).rejects.toThrow(/^DIRTY_WORKTREE: /)
    await expect(dispatch("worktree.remove", { path: wt, force: true })).resolves.toMatchObject({
      removed: true,
      salvaged: { ref: expect.stringContaining("refs/rove/salvage/feature-dirty-") },
    })
  })

  it("refuses gitignored-only work with the same code, naming the path", async () => {
    const wt = join(root, "ignored-only-worktree")
    writeFileSync(join(repo, ".gitignore"), "HANDOFF.md\n")
    execSync("git add .gitignore && git commit -q -m ignore", { cwd: repo, env: gitEnv })
    execSync(`git worktree add -b feature/ignored ${JSON.stringify(wt)}`, { cwd: repo, env: gitEnv })
    writeFileSync(join(wt, "HANDOFF.md"), "session notes")

    expect(execSync("git status --porcelain", { cwd: wt, env: gitEnv }).toString()).toBe("")

    await expect(dispatch("worktree.remove", { path: wt })).rejects.toThrow(/^DIRTY_WORKTREE: /)
    await expect(dispatch("worktree.remove", { path: wt })).rejects.toThrow(/HANDOFF\.md/)
    expect(existsSync(join(wt, "HANDOFF.md"))).toBe(true)

    await expect(dispatch("worktree.remove", { path: wt, force: true })).resolves.toMatchObject({ removed: true })
    expect(existsSync(wt)).toBe(false)
  })

  it("tears the engine session down BEFORE unlinking the directory", async () => {
    const wt = join(root, "live-worktree")
    execSync(`git worktree add -b feature/live ${JSON.stringify(wt)}`, { cwd: repo, env: gitEnv })

    const order: string[] = []
    const ctx = {
      activity: { stateOf: () => "idle" },
      runtime: {
        ...daemonRuntime,
        tearDownTaskSession: async (taskId: string) => {
          order.push(`teardown:${taskId}:dirExists=${existsSync(wt)}`)
        },
      },
      orch: {
        listTasks: () => [{ id: "task-live", worktreePath: wt }],
        clearWorktreePath: async () => {
          order.push("clearWorktreePath")
        },
      },
    } as unknown as DaemonHandlerContext

    await expect(
      dispatchDaemonRequest(createDaemonHandlerRegistry(), "worktree.remove", { path: wt }, ctx),
    ).resolves.toEqual({ removed: true })

    expect(order).toEqual(["teardown:task-live:dirExists=true", "clearWorktreePath"])
    expect(existsSync(wt)).toBe(false)
  })

  it("still removes the worktree when session teardown fails", async () => {
    const wt = join(root, "teardown-fails")
    execSync(`git worktree add -b feature/teardown-fails ${JSON.stringify(wt)}`, { cwd: repo, env: gitEnv })

    const ctx = {
      activity: { stateOf: () => "idle" },
      runtime: {
        ...daemonRuntime,
        tearDownTaskSession: async () => {
          throw new Error("session host unreachable")
        },
      },
      orch: { listTasks: () => [{ id: "task-x", worktreePath: wt }], clearWorktreePath: async () => {} },
    } as unknown as DaemonHandlerContext

    await expect(
      dispatchDaemonRequest(createDaemonHandlerRegistry(), "worktree.remove", { path: wt }, ctx),
    ).resolves.toEqual({ removed: true })
    expect(existsSync(wt)).toBe(false)
  })

  function ctxWithTask(task: { id: string; worktreePath: string; kind?: string }): DaemonHandlerContext {
    return {
      activity: { stateOf: () => "idle" },
      runtime: { ...daemonRuntime, tearDownTaskSession: async () => {} },
      orch: { listTasks: () => [task], clearWorktreePath: async () => {} },
    } as unknown as DaemonHandlerContext
  }

  it.each([["dir", "user-directory"]])(
    "refuses to delete a %s task's own directory, and leaves it on disk",
    async (kind, dir) => {
      const wt = join(root, dir)
      execSync(`git worktree add -b feature/${kind}-task ${JSON.stringify(wt)}`, { cwd: repo, env: gitEnv })

      await expect(
        dispatchDaemonRequest(
          createDaemonHandlerRegistry(),
          "worktree.remove",
          { path: wt },
          ctxWithTask({ id: `task-${kind}`, worktreePath: wt, kind }),
        ),
      ).rejects.toThrow(new RegExp(`^${NOT_A_ROVE_WORKTREE}: `))
      expect(existsSync(wt)).toBe(true)
    },
  )

  it("still removes a managed task's worktree", async () => {
    const wt = join(root, "managed-worktree")
    execSync(`git worktree add -b feature/managed ${JSON.stringify(wt)}`, { cwd: repo, env: gitEnv })

    await expect(
      dispatchDaemonRequest(
        createDaemonHandlerRegistry(),
        "worktree.remove",
        { path: wt },
        ctxWithTask({ id: "task-managed", worktreePath: wt, kind: "task" }),
      ),
    ).resolves.toEqual({ removed: true })
    expect(existsSync(wt)).toBe(false)
  })
})
