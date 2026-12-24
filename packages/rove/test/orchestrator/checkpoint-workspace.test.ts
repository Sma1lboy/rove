import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { WorkspaceCheckpoints } from "@sma1lboy/rove-core/orchestrator/checkpoints.ts"
import { Orchestrator } from "@sma1lboy/rove-core/orchestrator/core.ts"
import { TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

const DURABLE_WRITE_TIMEOUT_MS = 30_000

let tmpRoot: string
let repo: string
let wt: string
let store: TaskIndexStore
let orch: Orchestrator

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" })
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`)
  return r.stdout
}

const refsOf = (taskId: string): string[] =>
  git(repo, "for-each-ref", "--format=%(refname)", `refs/rove/checkpoints/${taskId}/`).split("\n").filter(Boolean)

beforeEach(async () => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "rove-ckpt-ws-"))
  repo = path.join(tmpRoot, "repo")
  fs.mkdirSync(repo)
  git(repo, "init", "-q", ".")
  git(repo, "config", "user.email", "t@example.com")
  git(repo, "config", "user.name", "T")
  fs.writeFileSync(path.join(repo, "a.txt"), "a0\n")
  git(repo, "add", "-A")
  git(repo, "commit", "-qm", "init")
  wt = path.join(tmpRoot, "wt")
  git(repo, "worktree", "add", "-q", wt, "-b", "feature")
  store = new TaskIndexStore({ homeDir: path.join(tmpRoot, "home") })
  await store.load()
  orch = new Orchestrator({ store, worktrees: new GitWorktreeManager() })
})

afterEach(() => {
  orch.dispose()
  fs.rmSync(tmpRoot, { recursive: true, force: true })
})

async function row(title: string, shares?: Task): Promise<Task> {
  return store.create({
    repo,
    title,
    branch: "feature",
    worktreePath: wt,
    status: "backlog",
    kind: "task",
    vendor: "claude",
    ...(shares ? { parentTaskId: shares.id, sharesWorkspaceOf: shares.id } : {}),
  })
}

describe("workspace-owned checkpoints", { timeout: DURABLE_WRITE_TIMEOUT_MS }, () => {
  it("a shared child resolves to its owner for scope, snapshot and list, and the owner dedups against it", async () => {
    const owner = await row("owner")
    const child = await row("child", owner)

    expect(orch.checkpointScope(child.id)).toEqual({
      ownerId: String(owner.id),
      sharerIds: [String(owner.id), String(child.id)],
    })
    expect(orch.canCheckpoint(child.id)).toBe(true)

    fs.writeFileSync(path.join(wt, "a.txt"), "a1\n")
    const fromChild = await orch.takeCheckpoint(child.id, { tabId: "tab-1" })
    expect(fromChild.created).toBe(true)
    expect(refsOf(String(owner.id))).toEqual([`refs/rove/checkpoints/${owner.id}/1`])
    expect(refsOf(String(child.id))).toEqual([])
    expect((await orch.listCheckpoints(child.id)).map((c) => c.n)).toEqual([1])

    expect((await orch.takeCheckpoint(owner.id)).created).toBe(false)
  })

  it("follows the owner's backend capability, not its kind: cow-clone checkpoints, borrowed does not", async () => {
    const make = (workspace: NonNullable<Task["workspace"]>, worktreePath: string) =>
      store.create({
        repo,
        title: workspace.backend,
        branch: "feature",
        worktreePath,
        status: "backlog",
        kind: "task",
        vendor: "claude",
        workspace,
      })
    const clone = await make({ backend: "cow-clone" }, wt)
    const borrowed = await make({ backend: "borrowed" }, repo)
    expect(orch.canCheckpoint(clone.id)).toBe(true)
    expect(orch.canCheckpoint(borrowed.id)).toBe(false)
    await expect(orch.takeCheckpoint(borrowed.id)).rejects.toThrow(/^NOT_CHECKPOINTABLE:/)
  })

  it("a computer that does not answer is named as the reason, not a missing workspace", async () => {
    const task = await store.create({
      repo: "ssh://bob@far:2222/home/bob/repo",
      title: "far",
      branch: "feature",
      worktreePath: "/home/bob/wt",
      status: "backlog",
      kind: "task",
      vendor: "claude",
    })
    const away = new Orchestrator({
      store,
      worktrees: Object.assign(new GitWorktreeManager(), { pathExists: async () => false }),
    })
    await expect(away.listCheckpoints(task.id)).rejects.toThrow(
      /^CHECKPOINT_REFUSED: nothing was changed: ssh:\/\/bob@far.* did not answer/,
    )
    away.dispose()
  })

  it("a rewind that was killed is put back when Rove starts again", async () => {
    const task = await row("cut off")
    await orch.takeCheckpoint(task.id)
    const dir = path.join(git(wt, "rev-parse", "--absolute-git-dir").trim(), "rove-rewind-999999999-0-x-y")
    fs.mkdirSync(path.join(dir, "out"), { recursive: true })
    fs.renameSync(path.join(wt, "a.txt"), path.join(dir, "out/a.txt"))
    const from = git(wt, "rev-parse", "HEAD:a.txt").trim()
    fs.writeFileSync(path.join(dir, "moves"), JSON.stringify({ files: [{ path: "a.txt", from, to: "" }], dirs: [] }))
    await orch.settleRewinds()
    expect(fs.readFileSync(path.join(wt, "a.txt"), "utf8")).toBe("a0\n")
    expect(fs.existsSync(dir)).toBe(false)
  })

  it("a sharer whose owner is not a managed task is not checkpointable", async () => {
    const owner = await store.create({
      repo,
      title: "checkout",
      branch: "",
      worktreePath: repo,
      status: "backlog",
      kind: "dir",
      vendor: "claude",
    })
    const child = await store.create({
      repo,
      title: "child of checkout",
      branch: "main",
      worktreePath: repo,
      status: "backlog",
      kind: "task",
      vendor: "claude",
      sharesWorkspaceOf: owner.id,
    })
    expect(orch.canCheckpoint(child.id)).toBe(false)
    await expect(orch.takeCheckpoint(child.id)).rejects.toThrow(/^NOT_CHECKPOINTABLE:/)
  })

  it("when the owner is deleted, the heir inherits its checkpoint history", async () => {
    const owner = await row("owner")
    const child = await row("child", owner)
    fs.writeFileSync(path.join(wt, "a.txt"), "a1\n")
    await orch.takeCheckpoint(owner.id)
    fs.writeFileSync(path.join(wt, "a.txt"), "a2\n")
    await orch.takeCheckpoint(owner.id)

    await orch.deleteTask(owner.id)

    expect(refsOf(String(owner.id))).toEqual([])
    expect(refsOf(String(child.id))).toEqual([
      `refs/rove/checkpoints/${child.id}/1`,
      `refs/rove/checkpoints/${child.id}/2`,
    ])
    expect(orch.checkpointScope(child.id).ownerId).toBe(String(child.id))
    await orch.rewindToCheckpoint(child.id, 1)
    expect(fs.readFileSync(path.join(wt, "a.txt"), "utf8")).toBe("a1\n")
  })

  it("when the history cannot be handed over, the delete goes on and says whose and to whom", async () => {
    const owner = await row("owner")
    const child = await row("child", owner)
    const left: unknown[] = []
    const answers = [async () => 2, async () => Promise.reject(new Error("gone"))]
    const worktrees = Object.assign(new GitWorktreeManager(), { moveTaskCheckpoints: () => answers.shift()?.() })
    const away = new Orchestrator({ store, worktrees })
    expect(await away.prepareTaskDeletion(owner.id, {}, (one) => left.push(one))).toBe(true)
    const next = await row("next", child)
    expect(await away.prepareTaskDeletion(child.id, {}, (one) => left.push(one))).toBe(true)
    away.dispose()
    expect(left).toEqual([
      { taskId: owner.id, to: child.id, count: 2 },
      { taskId: child.id, to: next.id, count: null },
    ])
  })

  it("when the owner is deleted, a folder session on the same worktree keeps the history and can still undo", async () => {
    const owner = await row("owner")
    const folder = (title: string) =>
      store.create({ repo: wt, title, branch: "", worktreePath: wt, status: "backlog", kind: "dir", vendor: "claude" })
    const second = await folder("folder session")
    fs.writeFileSync(path.join(wt, "a.txt"), "a1\n")
    await orch.takeCheckpoint(second.id)
    fs.writeFileSync(path.join(wt, "a.txt"), "a2\n")
    const { undo } = await orch.rewindToCheckpoint(second.id, 1)

    await orch.deleteTask(owner.id)
    expect(refsOf(String(owner.id))).toEqual([])
    expect(orch.canCheckpoint(second.id)).toBe(true)
    await orch.rewindToCheckpoint(second.id, { to: undo.n, undo: true })
    expect(fs.readFileSync(path.join(wt, "a.txt"), "utf8")).toBe("a2\n")

    const third = await folder("another")
    await orch.deleteTask(second.id)
    expect((await orch.listCheckpoints(third.id)).some((c) => c.n === undo.n)).toBe(true)
    await orch.deleteTask(third.id)
    expect(refsOf(String(third.id))).toEqual([])
    expect(fs.existsSync(path.join(wt, "a.txt"))).toBe(true)
  })

  it("a folder session that saves and goes back while its owner is being deleted loses no undo point", async () => {
    const owner = await row("owner")
    const second = await store.create({
      repo: wt,
      title: "folder session",
      branch: "",
      worktreePath: wt,
      status: "backlog",
      kind: "dir",
      vendor: "claude",
    })
    fs.writeFileSync(path.join(wt, "a.txt"), "a1\n")
    await orch.takeCheckpoint(second.id)
    fs.writeFileSync(path.join(wt, "a.txt"), "a2\n")
    const going = orch.rewindToCheckpoint(second.id, 1)
    const deleting = orch.deleteTask(owner.id)
    const saving = orch.takeCheckpoint(second.id).catch(() => undefined)
    const { undo } = await going
    await Promise.all([deleting, saving])
    await orch.takeCheckpoint(second.id)
    await orch.rewindToCheckpoint(second.id, { to: undo.n, undo: true })
    expect(fs.readFileSync(path.join(wt, "a.txt"), "utf8")).toBe("a2\n")
  })
})

describe("checkpoint scope with many sessions", () => {
  it("does work in step with the number of sessions, not with its square", () => {
    const folderReads = (count: number): number => {
      let reads = 0
      const tasks = Array.from({ length: count }, (_, i) => {
        const task = { id: `t${i}`, repo, kind: "task" }
        const get = () => {
          reads += 1
          return path.join(tmpRoot, `w${i}`)
        }
        return Object.defineProperty(task, "worktreePath", { get }) as unknown as Task
      })
      const byId = (id: unknown) => tasks.find((task) => task.id === id) as Task
      const none = {} as never
      const checkpoints = new WorkspaceCheckpoints({ get: byId, list: () => tasks }, none, none, byId)
      expect(checkpoints.canCheckpoint("t0")).toBe(true)
      expect(checkpoints.checkpointScope("t0")).toEqual({ ownerId: "t0", sharerIds: ["t0"] })
      return reads
    }
    expect(folderReads(800)).toBeLessThan(folderReads(200) * 5)
  })
})
