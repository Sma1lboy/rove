import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { WorkspaceCheckpoints } from "@sma1lboy/rove-core/orchestrator/checkpoints.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import type { DaemonActivityRegistry } from "@sma1lboy/rove-daemon/daemon/activity/activity-registry.ts"
import { OpenTurns } from "@sma1lboy/rove-daemon/daemon/activity/open-turns.ts"
import { snapshotTurn } from "@sma1lboy/rove-daemon/daemon/checkpoints/turn-snapshots.ts"
import type { RewindPlan } from "@sma1lboy/rove-daemon/daemon/contracts/checkpoint-contracts.ts"
import type { DaemonHandlerContext } from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { TASK, dispatch, fakeCtx } from "./handler-test-context.ts"

vi.setConfig({ testTimeout: 60_000 })
const mgr = new GitWorktreeManager()
const T0 = Date.now() - 3_600_000
let top: string
let wt: string
let ctx: DaemonHandlerContext
let rows: Record<string, unknown>[]

const git = (cwd: string, ...args: string[]) => {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" })
  if (r.status !== 0) throw new Error(r.stderr)
}
const put = (rel: string, text: string) => fs.writeFileSync(path.join(wt, rel), text)
const read = (rel: string) =>
  fs.existsSync(path.join(wt, rel)) ? fs.readFileSync(path.join(wt, rel), "utf8") : "<gone>"

beforeEach(() => {
  top = fs.mkdtempSync(path.join(os.tmpdir(), "rove-shared-folder-"))
  const repo = path.join(top, "repo")
  fs.mkdirSync(repo)
  git(repo, "init", "-q", ".")
  git(repo, "config", "user.email", "t@example.com")
  git(repo, "config", "user.name", "T")
  git(repo, "commit", "-q", "--allow-empty", "-m", "init")
  wt = path.join(top, "wt")
  git(repo, "worktree", "add", "-q", wt, "-b", "feature")
  rows = [{ ...TASK, id: "A", kind: "task", worktreePath: wt, repo }]
  const store = { get: (id: string) => rows.find((r) => r.id === id), list: () => rows }
  const real = new WorkspaceCheckpoints(
    store as never,
    mgr,
    { get: () => ({}) } as never,
    (id) => store.get(String(id)) as never,
  )
  const orch = {
    listTasks: () => rows,
    canCheckpoint: (id: string) => real.canCheckpoint(id),
    checkpointScope: (id: string) => real.checkpointScope(id),
    takeCheckpoint: real.takeCheckpoint.bind(real),
    listCheckpoints: real.listCheckpoints.bind(real),
    planRewind: real.planRewind.bind(real),
    rewindToCheckpoint: real.rewindToCheckpoint.bind(real),
  }
  const base = fakeCtx(orch as never).ctx
  const openTurns = new OpenTurns({
    path: path.join(top, "open-turns.json"),
    hostPid: async () => null,
    hostGone: async () => false,
    resumable: () => true,
    onInterrupted: async () => {},
    onTurn: (edge) => snapshotTurn(orch as never, base.checkpoints, edge),
  })
  ctx = {
    ...base,
    openTurns,
    activity: { ...base.activity, stateOf: () => undefined } as unknown as DaemonActivityRegistry,
  }
})
afterEach(() => fs.rmSync(top, { recursive: true, force: true }))

const report = async (kind: string, taskId: string, minute: number, wait = true) => {
  await dispatch("engine.reportEvent", { kind, taskId, tabId: "tab-1", at: T0 + minute * 60_000 }, ctx)
  if (wait) await ctx.checkpoints.drain()
}
const goBack = async (minute: number) => {
  const plan = (await dispatch(
    "task.rewindPlan",
    { taskId: "A", tabId: "tab-1", before: T0 + minute * 60_000 + 900 },
    ctx,
  )) as RewindPlan
  const files = plan.files.map((f) => `${f.path}:${f.owner}:${f.reverts}`)
  await dispatch("task.rewind", { taskId: "A", tabId: "tab-1", to: plan.target.n, expect: plan.token }, ctx)
  return files
}

it.each([
  ["the same folder", () => wt],
  ["a folder inside it", () => path.join(wt, "sub")],
  ["a link to it", () => path.join(top, "link")],
])("a session opened on %s of the worktree: its edits are kept, and it is told from mine", async (_where, folder) => {
  fs.mkdirSync(path.join(wt, "sub"))
  fs.symlinkSync(wt, path.join(top, "link"))
  rows.push({ ...TASK, id: "B", kind: "dir", worktreePath: folder(), repo: folder() })
  rows.push({ ...TASK, id: "C", kind: "dir", worktreePath: top, repo: top })
  expect(ctx.orch.checkpointScope("B")).toEqual({ ownerId: "A", sharerIds: ["A", "B"] })
  await report("turn-start", "A", 10)
  await report("turn-start", "B", 11)
  put("sub/b.txt", "B wrote this\n")
  await report("turn-complete", "B", 12)
  put("a.txt", "A wrote this\n")
  await report("turn-complete", "A", 13)
  put("later.txt", "A again\n")
  expect(await goBack(10)).toContain("sub/b.txt:other:false")
  expect(read("sub/b.txt")).toBe("B wrote this\n")
})

it("a sharing session whose engine reports no turn start: its edits are not mine", async () => {
  rows.push({ ...TASK, id: "B", kind: "task", worktreePath: wt, sharesWorkspaceOf: "A" })
  await report("turn-start", "A", 10)
  put("b.txt", "B wrote this\n")
  await report("turn-complete", "B", 12)
  await report("turn-complete", "A", 13)
  await goBack(10)
  expect(read("b.txt")).toBe("B wrote this\n")
})
