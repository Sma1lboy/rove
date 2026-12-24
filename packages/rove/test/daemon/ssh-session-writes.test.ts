import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { reportBranchDeletion } from "@sma1lboy/rove-api/cli/api/review/delete-branch-report.ts"
import { landPreflight } from "@sma1lboy/rove-core/orchestrator/land-preflight.ts"
import { landTask } from "@sma1lboy/rove-core/orchestrator/land.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import { addRemoteRepo } from "@sma1lboy/rove-core/state/repos/remote-repos.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import type { ApiEnvelope, ApiParams } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fakeSsh } from "./fake-ssh.ts"
import { type DaemonHarness, bootDaemonHarness, fakeOrchestrator } from "./harness.ts"

const SSH = "01SSHTASK000000000000000000"
const LOCAL = "01LOCALTASK0000000000000000"
const COMPUTER = "dev@far.test"

let base: string
let here: string
let far: string
let worktree: string
let farWorktree: string
let repo: string
let hub: DaemonHarness
const deleting = vi.fn(async () => true)

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()

function project(root: string, name: string): string {
  const app = join(root, "app")
  const wt = join(app, "wt")
  mkdirSync(app, { recursive: true })
  git(root, "init", "-q", "--bare", "app.git")
  git(app, "init", "-q", "-b", "main")
  writeFileSync(join(app, ".git", "info", "exclude"), "wt\n")
  writeFileSync(join(app, "note.txt"), `${name}\n`)
  git(app, "add", "-A")
  git(app, "commit", "-qm", "start")
  git(app, "remote", "add", "origin", join(root, "app.git"))
  git(app, "push", "-q", "origin", "main")
  git(app, "worktree", "add", "-q", "-b", "topic", wt)
  writeFileSync(join(wt, "topic.txt"), `${name}\n`)
  git(wt, "add", "-A")
  git(wt, "commit", "-qm", `topic ${name}`)
  writeFileSync(join(app, "later.txt"), `${name}\n`)
  git(app, "add", "-A")
  git(app, "commit", "-qm", "later")
  return wt
}

const stateOf = (root: string) => ({
  refs: git(join(root, "app"), "for-each-ref"),
  worktrees: git(join(root, "app"), "worktree", "list", "--porcelain"),
  status: git(join(root, "app"), "status", "--porcelain"),
  topic: git(join(root, "app", "wt"), "status", "--porcelain"),
  pushed: git(join(root, "app.git"), "for-each-ref"),
})

const row = (id: string, repoKey: string) =>
  ({
    id,
    title: "far work",
    repo: repoKey,
    branch: "topic",
    baseRef: "main",
    worktreePath: worktree,
    kind: "task",
    status: "in_progress",
    vendor: "claude",
    createdAt: 0,
    updatedAt: 0,
  }) as unknown as Task

const invoke = (verb: string, params: ApiParams) =>
  hub.client().request<ApiEnvelope>("api.invoke", { verb, params: { "task-id": SSH, ...params } })

async function refusal(verb: string, params: ApiParams = {}) {
  const reply = await invoke(verb, params)
  if (reply.ok) throw new Error(`${verb} went ahead: ${JSON.stringify(reply.result)}`)
  return reply.error
}

beforeEach(async () => {
  base = realpathSync(mkdtempSync(join(tmpdir(), "rove-ssh-writes-")))
  here = join(base, "shared")
  far = join(base, "elsewhere")
  for (const key of ["GIT_AUTHOR", "GIT_COMMITTER"]) {
    vi.stubEnv(`${key}_NAME`, "t")
    vi.stubEnv(`${key}_EMAIL`, "t@example.com")
  }
  worktree = project(here, "this computer")
  farWorktree = project(far, "the ssh computer")
  const bin = fakeSsh(base, here, far)
  for (const tool of ["gh", "claude", "codex"])
    writeFileSync(join(bin, tool), `#!/bin/sh\necho "${tool} $*" >> '${base}/ran.log'\nexit 1\n`, { mode: 0o755 })
  vi.stubEnv("PATH", `${bin}:${process.env.PATH}`)
  const home = join(base, "hub")
  mkdirSync(home)
  deleting.mockClear()
  const rows = () => [row(SSH, repo), row(LOCAL, join(here, "app"))]
  const find = (id: string) => rows().find((task) => task.id === id)
  hub = await bootDaemonHarness({
    home,
    orchestrator: fakeOrchestrator({
      listTasks: rows,
      getTask: find,
      landPreflight: (id: string) => landPreflight(find(id) as Task),
      landTask: (id: string) => landTask(find(id) as Task),
      prepareTaskDeletion: deleting,
    }),
  })
  repo = addRemoteRepo({ host: "far.test", user: "dev", basePath: join(here, "app"), auth: { kind: "key" } }).key
})

afterEach(async () => {
  await hub.close()
  vi.unstubAllEnvs()
  rmSync(base, { recursive: true, force: true })
})

describe("a session of an ssh project, with a repository at the same path on this computer", () => {
  it.each([
    ["verify", {}, "REMOTE_WORKTREE_UNSUPPORTED"],
    ["verify", { "risk-only": true }, "REMOTE_WORKTREE_UNSUPPORTED"],
    ["publish", {}, "REMOTE_WORKTREE_UNSUPPORTED"],
    ["land", { verify: true }, "VERIFY_UNSUPPORTED"],
    ["sync", {}, "REMOTE_WORKTREE_UNSUPPORTED"],
    ["delete", { "delete-remote": true }, "REMOTE_WORKTREE_UNSUPPORTED"],
  ] as const)("%s %o is refused and neither repository changes", async (verb, params, code) => {
    const before = [stateOf(here), stateOf(far)]
    const error = await refusal(verb, params)
    expect(error).toMatchObject({ code })
    expect(error.message).toContain("ssh://")
    expect(error.message).toContain(COMPUTER)
    expect([stateOf(here), stateOf(far)]).toEqual(before)
    expect(existsSync(join(base, "ran.log"))).toBe(false)
    expect(deleting).not.toHaveBeenCalled()
  })

  it("integrate refuses it by id or project, and leaves it out of a mixed list", async () => {
    for (const params of [{ "task-ids": SSH }, { "task-ids": `${LOCAL},${SSH}` }, { repo }]) {
      const reply = await hub.client().request<ApiEnvelope>("api.invoke", { verb: "integrate", params })
      if (reply.ok) throw new Error(`integrate went ahead: ${JSON.stringify(reply.result)}`)
      expect(reply.error).toMatchObject({ code: "REMOTE_WORKTREE_UNSUPPORTED" })
      expect(reply.error.message).toContain(COMPUTER)
    }
    const params = { repo: join(here, "app") }
    const local = await hub.client().request<ApiEnvelope>("api.invoke", { verb: "integrate", params })
    expect(local).toMatchObject({ ok: true, result: { tasks: [{ taskId: LOCAL }] } })
  })

  it("a local session at that same path still publishes from here", async () => {
    await invoke("publish", { "task-id": LOCAL })
    expect(stateOf(here).pushed).toContain("refs/heads/topic")
    expect(stateOf(far).pushed).not.toContain("refs/heads/topic")
  })

  it("a document is not written into the checkout here", async () => {
    const client = hub.client()
    await client.request("doc.create", { taskId: SSH, name: "plan.md", text: "plan" })
    const { doc } = await client.request<{ doc: { rev: string } }>("doc.read", { taskId: SSH, name: "plan.md" })
    const asks = { taskId: SSH, name: "plan.md", rev: doc.rev }
    const path = join(worktree, "plan.md")
    const asked = client.request("doc.export", { ...asks, path })
    await expect(asked).rejects.toThrow(COMPUTER)
    expect(existsSync(path)).toBe(false)
    const outside = join(base, "plan.md")
    await client.request("doc.export", { ...asks, path: outside })
    expect(existsSync(outside)).toBe(true)
  })

  it("land, branch rename, checkpoint, rewind and removal happen over there only", async () => {
    const before = stateOf(here)
    const manager = new GitWorktreeManager()
    await manager.takeCheckpoint(worktree, SSH)
    writeFileSync(join(farWorktree, "topic.txt"), "changed\n")
    await manager.takeCheckpoint(worktree, SSH)
    await manager.rewindToCheckpoint(worktree, SSH, 1)
    expect(git(farWorktree, "status", "--porcelain")).toBe("")
    expect(await invoke("land", {})).toMatchObject({ ok: true, result: { landedOn: "main" } })
    expect(git(join(far, "app"), "log", "-1", "--format=%s")).toBe("Land topic")
    await manager.renameBranch(worktree, "topic", "renamed")
    expect(git(farWorktree, "branch", "--show-current")).toBe("renamed")
    await manager.remove(worktree, { force: true, deleteBranch: true, repo, branch: "renamed" })
    expect(existsSync(farWorktree)).toBe(false)
    expect(git(join(far, "app"), "branch", "--list", "renamed")).toBe("")
    expect(stateOf(here)).toEqual(before)
  }, 30_000)

  it("the branch report says what is on the ssh computer, or that it could not look", async () => {
    const report = (branch: string) =>
      reportBranchDeletion(repo, branch, { deleteBranch: true, force: false, deleteRemote: false })
    expect(await report("topic")).toMatchObject({ deleted: false, keptReason: expect.stringContaining(COMPUTER) })
    expect(await report("gone")).toEqual({ branch: "gone", deleted: true })
    writeFileSync(join(base, "cut"), "")
    expect(await report("gone")).toMatchObject({ deleted: false, keptReason: expect.stringContaining(COMPUTER) })
  })
})
