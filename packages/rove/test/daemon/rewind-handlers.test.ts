import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import type { DaemonActivityRegistry } from "@sma1lboy/rove-daemon/daemon/activity/activity-registry.ts"
import { OpenTurns } from "@sma1lboy/rove-daemon/daemon/activity/open-turns.ts"
import { snapshotTurn } from "@sma1lboy/rove-daemon/daemon/checkpoints/turn-snapshots.ts"
import type {
  RewindPlan,
  RewindRequest,
  TakeCheckpointOpts,
} from "@sma1lboy/rove-daemon/daemon/contracts/checkpoint-contracts.ts"
import type { DaemonHandlerContext } from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { TASK, dispatch, fakeCtx } from "./handler-test-context.ts"

vi.setConfig({ testTimeout: 30_000 })

let tmpRoot: string
let wt: string
let ctx: DaemonHandlerContext
let states: Record<string, string>
const mgr = new GitWorktreeManager()
const T0 = Date.now() - 3_600_000

function git(cwd: string, ...args: string[]): void {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" })
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`)
}
const put = (rel: string, text: string) => fs.writeFileSync(path.join(wt, rel), text)
const has = (rel: string) => fs.existsSync(path.join(wt, rel))

beforeEach(async () => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "rove-rewind-daemon-"))
  const repo = path.join(tmpRoot, "repo")
  fs.mkdirSync(repo)
  git(repo, "init", "-q", ".")
  git(repo, "config", "user.email", "t@example.com")
  git(repo, "config", "user.name", "T")
  git(repo, "commit", "-q", "--allow-empty", "-m", "init")
  wt = path.join(tmpRoot, "wt")
  git(repo, "worktree", "add", "-q", wt, "-b", "feature")
  states = {}
  const orch = {
    listTasks: () => ["t1", "child1"].map((id) => ({ ...TASK, id, worktreePath: wt })),
    canCheckpoint: () => true,
    checkpointScope: () => ({ ownerId: "t1", sharerIds: ["t1", "child1"] }),
    takeCheckpoint: (_: string, opts?: TakeCheckpointOpts) => mgr.takeCheckpoint(wt, "t1", opts),
    listCheckpoints: () => mgr.listCheckpoints(wt, "t1"),
    planRewind: (_: string, req: RewindRequest) => mgr.planRewind(wt, "t1", req),
    rewindToCheckpoint: (_: string, req: RewindRequest) => mgr.rewindToCheckpoint(wt, "t1", req),
  }
  const base = fakeCtx(orch).ctx
  const openTurns = new OpenTurns({
    path: path.join(tmpRoot, "open-turns.json"),
    hostPid: async () => null,
    hostGone: async () => false,
    resumable: () => true,
    onInterrupted: async () => {},
    onTurn: (edge) => snapshotTurn(orch, base.checkpoints, edge),
  })
  ctx = {
    ...base,
    openTurns,
    activity: {
      ...base.activity,
      stateOf: (id: string, tab: string | null) => states[`${id}::${tab}`],
    } as unknown as DaemonActivityRegistry,
  }
  await report("turn-start", "child1", 0)
  await report("turn-complete", "child1", 1)
})

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true })
})

async function report(kind: string, taskId: string, minute: number): Promise<void> {
  await dispatch("engine.reportEvent", { kind, taskId, tabId: "tab-1", at: T0 + minute * 60_000 }, ctx)
  await ctx.checkpoints.drain()
}
const plan = (minute: number) =>
  dispatch("task.rewindPlan", { taskId: "t1", tabId: "tab-1", before: T0 + minute * 60_000 + 900 }, ctx) as Promise<
    RewindPlan & { workspaceTaskId: string }
  >

it("finds the files as they were at a message, and who changed each one since", async () => {
  await report("turn-start", "t1", 10)
  put("first.txt", "t1\n")
  await report("turn-complete", "t1", 12)
  put("person.txt", "by hand\n")
  await report("turn-start", "t1", 20)
  put("second.txt", "t1\n")
  await report("turn-complete", "t1", 22)
  await report("turn-start", "child1", 30)
  put("child.txt", "child\n")
  await report("turn-complete", "child1", 32)

  const owners = (p: RewindPlan) => Object.fromEntries(p.files.map((f) => [f.path, f.owner]))
  expect(owners(await plan(10))).toEqual({
    "child.txt": "other",
    "first.txt": "mine",
    "person.txt": "hand",
    "second.txt": "mine",
  })
  const second = await plan(20)
  expect(owners(second)).toEqual({ "child.txt": "other", "second.txt": "mine" })

  const done = (await dispatch(
    "task.rewind",
    { taskId: "t1", tabId: "tab-1", to: second.target.n, expect: second.token },
    ctx,
  )) as { undo: { n: number } }
  expect([has("first.txt"), has("second.txt"), has("child.txt"), has("person.txt")]).toEqual([true, false, true, true])
  await dispatch("task.rewind", { taskId: "t1", tabId: "tab-1", to: done.undo.n, undo: true }, ctx)
  expect(has("second.txt")).toBe(true)
})

it("credits a turn stopped with Esc to the session, not to a person", async () => {
  await report("turn-start", "t1", 10)
  put("half.txt", "half done\n")
  await dispatch("engine.reportEvent", { source: "stop", taskId: "t1", tabId: "tab-1" }, ctx)
  await ctx.checkpoints.drain()
  expect((await plan(10)).files.map((f) => [f.path, f.owner])).toEqual([["half.txt", "mine"]])
})

it("keeps one start and one end for a turn, however often the engine says it is working", async () => {
  await report("turn-start", "t1", 10)
  put("first.txt", "half\n")
  await report("turn-start", "t1", 11)
  await report("turn-complete", "t1", 12)
  const kinds = (await mgr.listCheckpoints(wt, "t1")).slice(1).map((c) => c.kind ?? "end")
  expect(kinds).toEqual(["start", "end"])
})

it("refuses only while this session itself is mid-turn, and says when no snapshot is left", async () => {
  await report("turn-start", "t1", 10)
  put("half.txt", "half\n")
  states["t1::tab-1"] = "running"
  const to = (await plan(10)).target.n
  await expect(dispatch("task.rewind", { taskId: "t1", tabId: "tab-1", to }, ctx)).rejects.toThrow(/^TASK_BUSY:/)
  expect(has("half.txt")).toBe(true)
  states = { "child1::tab-1": "running" }
  await dispatch("task.rewind", { taskId: "t1", tabId: "tab-1", to }, ctx)
  expect(has("half.txt")).toBe(false)
  await expect(plan(-60)).rejects.toThrow(/^NO_CHECKPOINT:/)
  git(wt, "update-ref", "-d", `refs/rove/checkpoints/t1/${to}`)
  await expect(plan(10)).rejects.toThrow(/^NO_CHECKPOINT:/)
})
