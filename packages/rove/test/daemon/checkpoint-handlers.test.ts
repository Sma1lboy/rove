import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import type { DaemonActivityRegistry } from "@sma1lboy/rove-daemon/daemon/activity/activity-registry.ts"
import type { DaemonHandlerContext } from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { TASK, dispatch, fakeCtx } from "./handler-test-context.ts"

let tmpRoot: string
let wt: string
const mgr = new GitWorktreeManager()

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" })
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`)
  return r.stdout
}

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "rove-ckpt-daemon-"))
  const repo = path.join(tmpRoot, "repo")
  fs.mkdirSync(repo)
  git(repo, "init", "-q", ".")
  git(repo, "config", "user.email", "t@example.com")
  git(repo, "config", "user.name", "T")
  fs.writeFileSync(path.join(repo, "a.txt"), "a0\n")
  git(repo, "add", "-A")
  git(repo, "commit", "-qm", "init")
  wt = path.join(tmpRoot, "wt")
  git(repo, "worktree", "add", "-q", wt, "-b", "feature")
})

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true })
})

const SHARERS = ["t1", "child1"]
const scopeOf = (id: string) => ({ ownerId: SHARERS.includes(id) ? "t1" : id, sharerIds: SHARERS })

function ctxFor(
  opts: { checkpointable?: boolean; engineState?: string; engineStates?: Record<string, string> } = {},
): DaemonHandlerContext {
  const { ctx } = fakeCtx({
    listTasks: () => [{ ...TASK, worktreePath: wt }],
    canCheckpoint: () => opts.checkpointable !== false,
    checkpointScope: scopeOf,
    takeCheckpoint: (id: string, o?: { tabId?: string }) => mgr.takeCheckpoint(wt, scopeOf(id).ownerId, o),
    listCheckpoints: (id: string) => mgr.listCheckpoints(wt, scopeOf(id).ownerId),
    rewindToCheckpoint: (id: string, n: number) => mgr.rewindToCheckpoint(wt, scopeOf(id).ownerId, n),
  })
  return {
    ...ctx,
    activity: {
      ...ctx.activity,
      stateOf: (id: string) => opts.engineStates?.[id] ?? opts.engineState,
    } as unknown as DaemonActivityRegistry,
  }
}

const turnComplete = (ctx: DaemonHandlerContext, taskId = "t1") =>
  dispatch("engine.reportEvent", { kind: "turn-complete", taskId, tabId: "tab-2" }, ctx)

describe("turn-complete checkpoints", () => {
  it("snapshots the worktree after the report, skips an unchanged tree, and takes the next number after an edit", async () => {
    const ctx = ctxFor()
    fs.writeFileSync(path.join(wt, "a.txt"), "a1\n")

    await turnComplete(ctx)
    await ctx.checkpoints.drain()
    const first = await mgr.listCheckpoints(wt, "t1")
    expect(first.map((c) => [c.n, c.tabId])).toEqual([[1, "tab-2"]])

    await turnComplete(ctx)
    await ctx.checkpoints.drain()
    expect((await mgr.listCheckpoints(wt, "t1")).length).toBe(1)

    fs.writeFileSync(path.join(wt, "new.txt"), "n\n")
    await turnComplete(ctx)
    await ctx.checkpoints.drain()
    expect((await mgr.listCheckpoints(wt, "t1")).map((c) => c.n)).toEqual([1, 2])
    expect(git(wt, "log", "--format=%s")).toBe("init\n")
  })

  it("does not checkpoint a task the orchestrator gates out, nor on other event kinds", async () => {
    const gated = ctxFor({ checkpointable: false })
    await turnComplete(gated)
    await gated.checkpoints.drain()
    const open = ctxFor()
    await dispatch("engine.reportEvent", { kind: "turn-start", taskId: "t1", tabId: "tab-2" }, open)
    await open.checkpoints.drain()
    expect(await mgr.listCheckpoints(wt, "t1")).toEqual([])
  })
})

describe("a work tree mid-merge", () => {
  it("skips the turn checkpoint without failing the report, and refuses a manual one with the reason", async () => {
    const ctx = ctxFor()
    fs.writeFileSync(path.resolve(wt, git(wt, "rev-parse", "--git-path", "MERGE_HEAD").trim()), "x\n")

    await turnComplete(ctx)
    await ctx.checkpoints.drain()
    expect(await mgr.listCheckpoints(wt, "t1")).toEqual([])
    await expect(dispatch("task.checkpoint", { taskId: "t1" }, ctx)).rejects.toThrow(/^CHECKPOINT_REFUSED: a merge/)
  })
})

describe("task.rewind", () => {
  it("refuses while the engine is running unless forced, and reports the undo checkpoint", async () => {
    const busy = ctxFor({ engineState: "running" })
    fs.writeFileSync(path.join(wt, "a.txt"), "a1\n")
    await dispatch("task.checkpoint", { taskId: "t1" }, busy)
    fs.writeFileSync(path.join(wt, "a.txt"), "a2\n")

    await expect(dispatch("task.rewind", { taskId: "t1", to: 1 }, busy)).rejects.toThrow(/^TASK_BUSY:/)
    expect(fs.readFileSync(path.join(wt, "a.txt"), "utf8")).toBe("a2\n")

    const res = (await dispatch("task.rewind", { taskId: "t1", to: 1, force: true }, busy)) as {
      target: { n: number }
      undo: { n: number }
    }
    expect(res.target.n).toBe(1)
    expect(res.undo.n).toBe(2)
    expect(fs.readFileSync(path.join(wt, "a.txt"), "utf8")).toBe("a1\n")
  })

  it("rejects a missing or non-positive --to before touching anything", async () => {
    const ctx = ctxFor()
    await expect(dispatch("task.rewind", { taskId: "t1" }, ctx)).rejects.toThrow(/to must be/)
    await expect(dispatch("task.rewind", { taskId: "t1", to: 0 }, ctx)).rejects.toThrow(/to must be/)
  })

  it("lists checkpoints in numeric order over task.checkpointList", async () => {
    const ctx = ctxFor()
    for (const v of ["1", "2"]) {
      fs.writeFileSync(path.join(wt, "a.txt"), `v${v}\n`)
      await dispatch("task.checkpoint", { taskId: "t1" }, ctx)
    }
    const res = (await dispatch("task.checkpointList", { taskId: "t1" }, ctx)) as { checkpoints: { n: number }[] }
    expect(res.checkpoints.map((c) => c.n)).toEqual([1, 2])
  })
})

describe("a workspace shared by an owner and a child", () => {
  it("checkpoints a child's turn under the owner's id, and only marks the end of a turn that changed nothing", async () => {
    const ctx = ctxFor()
    fs.writeFileSync(path.join(wt, "a.txt"), "a1\n")

    await turnComplete(ctx, "child1")
    await ctx.checkpoints.drain()
    expect((await mgr.listCheckpoints(wt, "t1")).map((c) => c.n)).toEqual([1])
    expect(await mgr.listCheckpoints(wt, "child1")).toEqual([])

    await turnComplete(ctx, "t1")
    await ctx.checkpoints.drain()
    const [changed, unchanged, ...more] = await mgr.listCheckpoints(wt, "t1")
    expect(changed?.kind).toBeUndefined()
    expect(unchanged).toMatchObject({ kind: "end", tree: changed?.tree, who: expect.stringMatching(/^t1::/) })
    expect(more).toEqual([])
  })

  it("lists, checkpoints and rewinds a child's --task-id against the owner's history and names it", async () => {
    const ctx = ctxFor()
    fs.writeFileSync(path.join(wt, "a.txt"), "a1\n")
    const taken = (await dispatch("task.checkpoint", { taskId: "child1" }, ctx)) as {
      workspaceTaskId: string
      checkpoint: { n: number }
    }
    expect(taken).toMatchObject({ workspaceTaskId: "t1", created: true, checkpoint: { n: 1 } })

    fs.writeFileSync(path.join(wt, "a.txt"), "a2\n")
    const listed = (await dispatch("task.checkpointList", { taskId: "child1" }, ctx)) as {
      workspaceTaskId: string
      checkpoints: { n: number }[]
    }
    expect(listed.workspaceTaskId).toBe("t1")
    expect(listed.checkpoints.map((c) => c.n)).toEqual([1])

    const rewound = (await dispatch("task.rewind", { taskId: "child1", to: 1 }, ctx)) as { workspaceTaskId: string }
    expect(rewound.workspaceTaskId).toBe("t1")
    expect(fs.readFileSync(path.join(wt, "a.txt"), "utf8")).toBe("a1\n")
  })

  it("refuses a rewind while a sibling sharer's engine runs, naming it, unless forced", async () => {
    const ctx = ctxFor({ engineStates: { child1: "running" } })
    fs.writeFileSync(path.join(wt, "a.txt"), "a1\n")
    await dispatch("task.checkpoint", { taskId: "t1" }, ctx)
    fs.writeFileSync(path.join(wt, "a.txt"), "a2\n")

    await expect(dispatch("task.rewind", { taskId: "t1", to: 1 }, ctx)).rejects.toThrow(/^TASK_BUSY:.*child1/)
    expect(fs.readFileSync(path.join(wt, "a.txt"), "utf8")).toBe("a2\n")

    await dispatch("task.rewind", { taskId: "t1", to: 1, force: true }, ctx)
    expect(fs.readFileSync(path.join(wt, "a.txt"), "utf8")).toBe("a1\n")
  })
})
