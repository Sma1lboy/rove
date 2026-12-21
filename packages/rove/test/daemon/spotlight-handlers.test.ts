import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { executeVerb } from "@sma1lboy/rove-api/cli/api/runtime/invoke.ts"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { SpotlightManager } from "@sma1lboy/rove-core/orchestrator/worktree/spotlight.ts"
import type { DaemonTask } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import type { DaemonHandlerContext } from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
import { TaskDeletionRunner } from "@sma1lboy/rove-daemon/daemon/tasks/task-deletion-runner.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { TASK, dispatch, fakeCtx } from "./handler-test-context.ts"

vi.setConfig({ testTimeout: 30_000 })

let tmpRoot: string
let repo: string
let wt: string
let spotlight: SpotlightManager

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" })
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`)
  return r.stdout
}

function makeCtx(tasks: readonly DaemonTask[]): DaemonHandlerContext {
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const { ctx } = fakeCtx({
    listTasks: () => [...tasks],
    getTask: (id: string) => byId.get(id),
  })
  return { ...ctx, spotlight }
}

function rpcFor(ctx: DaemonHandlerContext): DaemonRpc {
  return {
    request: (name, payload) => dispatch(name, payload ?? {}, ctx) as Promise<never>,
    subscribe: async () => {},
    onChannel: () => () => {},
  }
}

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "rove-spotlight-daemon-"))
  repo = path.join(tmpRoot, "repo")
  fs.mkdirSync(repo)
  git(repo, "init", "-q", ".")
  git(repo, "config", "user.email", "t@example.com")
  git(repo, "config", "user.name", "T")
  fs.writeFileSync(path.join(repo, "a.txt"), "base\n")
  git(repo, "add", "-A")
  git(repo, "commit", "-qm", "init")
  wt = path.join(tmpRoot, "wt")
  git(repo, "worktree", "add", "-q", wt, "-b", "feat/spotlight")
  spotlight = new SpotlightManager({ debounceMs: 50 })
})

afterEach(async () => {
  await spotlight.closeAll()
  fs.rmSync(tmpRoot, { recursive: true, force: true })
})

describe("spotlight daemon handlers and CLI verb", () => {
  it("enables, reports status, and disables through `rove api spotlight`", async () => {
    fs.writeFileSync(path.join(wt, "a.txt"), "from-worktree\n")
    const task: DaemonTask = { ...TASK, id: "t1", repo, worktreePath: wt, branch: "feat/spotlight" }
    const ctx = makeCtx([task])
    const client = rpcFor(ctx)

    const onRes = await executeVerb("spotlight", { argv: ["--task-id", "t1"] }, { client })
    expect(onRes.ok).toBe(true)
    expect(fs.readFileSync(path.join(repo, "a.txt"), "utf8")).toBe("from-worktree\n")

    const statusRes = await executeVerb("spotlight", { argv: ["--status"] }, { client })
    expect(statusRes.ok).toBe(true)
    expect(statusRes.ok && (statusRes.result as { active: boolean; spotlight: { taskId: string } })).toMatchObject({
      active: true,
      spotlight: { taskId: "t1" },
    })

    const offRes = await executeVerb("spotlight", { argv: ["--off", "--repo", repo] }, { client })
    expect(offRes.ok).toBe(true)
    expect(fs.readFileSync(path.join(repo, "a.txt"), "utf8")).toBe("base\n")
    expect(git(repo, "status", "--porcelain")).toBe("")
  })

  it("rejects conflicting flags and missing --task-id on --on with BAD_FLAG", async () => {
    const ctx = makeCtx([])
    const client = rpcFor(ctx)

    const conflict = await executeVerb("spotlight", { argv: ["--on", "--off"] }, { client })
    expect(conflict.ok).toBe(false)
    expect(!conflict.ok && conflict.error.code).toBe("BAD_FLAG")

    const missingId = await executeVerb("spotlight", { argv: ["--on"] }, { client })
    expect(missingId.ok).toBe(false)
    expect(!missingId.ok && missingId.error.code).toBe("BAD_FLAG")
  })

  it.each([
    {
      label: "remote repo",
      makeTask: (): DaemonTask => ({
        ...TASK,
        id: "r1",
        repo: "ssh://dev@box/proj",
        worktreePath: "ssh://dev@box/proj/.rove/worktrees/wt",
      }),
    },
    {
      label: "remote backend",
      makeTask: (): DaemonTask => ({ ...TASK, id: "r2", repo, worktreePath: wt, workspace: { backend: "remote" } }),
    },
    {
      label: "directory task",
      makeTask: (): DaemonTask => ({ ...TASK, id: "d1", kind: "dir", repo, worktreePath: repo }),
    },
    {
      label: "multi-repo task",
      makeTask: (): DaemonTask => ({
        ...TASK,
        id: "m1",
        repo,
        worktreePath: wt,
        extraRepos: [
          {
            name: "sub",
            repo: path.join(tmpRoot, "other"),
            branch: "b",
            worktreePath: path.join(tmpRoot, "other-wt"),
          },
        ],
      }),
    },
    {
      label: "layerfs backend",
      makeTask: (): DaemonTask => ({ ...TASK, id: "l1", repo, worktreePath: wt, workspace: { backend: "layerfs" } }),
    },
  ])("rejects $label with SPOTLIGHT_UNSUPPORTED", async ({ makeTask }) => {
    const task = makeTask()
    const ctx = makeCtx([task])
    const res = await executeVerb("spotlight", { argv: ["--task-id", task.id] }, { client: rpcFor(ctx) })
    expect(res.ok).toBe(false)
    expect(!res.ok && res.error.code).toBe("SPOTLIGHT_UNSUPPORTED")
  })

  it("automatically stops spotlight and restores main repo when the task is deleted", async () => {
    fs.writeFileSync(path.join(wt, "a.txt"), "during-task\n")
    const task: DaemonTask = { ...TASK, id: "t1", repo, worktreePath: wt, branch: "feat/spotlight" }
    const ctx = makeCtx([task])

    await dispatch("worktree.spotlightEnable", { taskId: "t1" }, ctx)
    expect(fs.readFileSync(path.join(repo, "a.txt"), "utf8")).toBe("during-task\n")
    expect(spotlight.hasActive()).toBe(true)

    const order: string[] = []
    const runner = new TaskDeletionRunner(
      {
        beginTaskDeletion: async () => true,
        finishTaskDeletion: async () => {
          order.push(`finish:active=${spotlight.hasActive()}`)
        },
        getTask: () => task,
        listTasks: () => [task],
      },
      { tearDownTaskSession: async () => {} },
      async (taskId) => {
        await spotlight.stopForTask(taskId)
        order.push(`cleared:active=${spotlight.hasActive()}`)
      },
    )

    runner.enqueue("t1")
    await runner.drain()

    expect(order).toEqual(["cleared:active=false", "finish:active=false"])
    expect(spotlight.hasActive()).toBe(false)
    expect(fs.readFileSync(path.join(repo, "a.txt"), "utf8")).toBe("base\n")
    expect(git(repo, "status", "--porcelain")).toBe("")
  })

  it("stops spotlight before worktree.remove deletes the worktree", async () => {
    fs.writeFileSync(path.join(wt, "a.txt"), "before-remove\n")
    const task: DaemonTask = { ...TASK, id: "t1", repo, worktreePath: wt, branch: "feat/spotlight" }
    const base = makeCtx([task])
    let activeDuringRemove: boolean | null = null
    const ctx: DaemonHandlerContext = {
      ...base,
      runtime: {
        ...base.runtime,
        tearDownTaskSession: async () => {},
        removeWorktree: async () => {
          activeDuringRemove = spotlight.hasActive()
          return null
        },
      },
      orch: {
        ...base.orch,
        clearWorktreePath: async () => {},
      },
    }

    await dispatch("worktree.spotlightEnable", { taskId: "t1" }, ctx)
    expect(fs.readFileSync(path.join(repo, "a.txt"), "utf8")).toBe("before-remove\n")

    await dispatch("worktree.remove", { path: wt, force: true }, ctx)
    expect(activeDuringRemove).toBe(false)
    expect(spotlight.hasActive()).toBe(false)
    expect(fs.readFileSync(path.join(repo, "a.txt"), "utf8")).toBe("base\n")
    expect(git(repo, "status", "--porcelain")).toBe("")
  })
})
