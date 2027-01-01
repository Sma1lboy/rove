import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { basename, dirname, join } from "node:path"
import { worktreeRowLabel } from "@sma1lboy/rove-client/sidebar/tree-labels.ts"
import { buildEngineSessionLaunch } from "@sma1lboy/rove-core/engine/session/session-launch.ts"
import { Orchestrator } from "@sma1lboy/rove-core/orchestrator/core.ts"
import { TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import type { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import { pathRejection } from "@sma1lboy/rove-core/state/repos/project-eligibility.ts"
import { addSavedRepo } from "@sma1lboy/rove-core/state/repos/repos.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { routineDir } from "@sma1lboy/rove-daemon/daemon/automations/routine-dir.ts"
import { runAutoTitlePass } from "@sma1lboy/rove-daemon/daemon/quota/auto-title-poller.ts"
import { serializeTask } from "@sma1lboy/rove-daemon/daemon/tasks/serialize-task.ts"
import { sessionFoldersRoot } from "@sma1lboy/rove-daemon/daemon/worktree/session-folder.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { bootDaemonHarness } from "./harness.ts"

const dirs: string[] = []
const tmp = (name: string) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), name)))
  dirs.push(dir)
  return dir
}

let orch: Orchestrator
let h: Awaited<ReturnType<typeof bootDaemonHarness>>

beforeEach(async () => {
  const store = new TaskIndexStore({ homeDir: tmp("rove-own-folder-") })
  await store.load()
  orch = new Orchestrator({ store, worktrees: {} as unknown as GitWorktreeManager })
  h = await bootDaemonHarness({ orchestrator: orch })
})

afterEach(async () => {
  await h.close()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

async function open(payload: Record<string, unknown>): Promise<Task> {
  const { taskId } = await h.client().request<{ taskId: string }>("task.openDir", payload)
  return orch.getTask(taskId) as Task
}
const noFolder = () => open({ dir: homedir(), noProject: true })

const launchIn = (dir: string, kind: "dir" | "task" = "dir") =>
  buildEngineSessionLaunch({
    task: { id: "t", kind, vendor: "claude" },
    worktreePath: dir,
    shell: "/bin/zsh",
    argv: ["claude"],
    promptIntent: { kind: "none" },
  }).command[2] ?? ""

describe("a session without a folder", () => {
  it("starts in an empty folder of its own, which Claude does not ask about", async () => {
    const [one, two] = [await noFolder(), await noFolder()]
    for (const task of [one, two]) {
      expect(dirname(task.worktreePath)).toBe(realpathSync(sessionFoldersRoot()))
      expect(existsSync(task.worktreePath)).toBe(true)
      expect(await orch.ensureWorktree(task.id)).toBe(task.worktreePath)
      expect(launchIn(task.worktreePath)).toMatch(/_trust-claude-worktree\S* \S*--exact\S* \S*sessions\//)
    }
    expect(one.worktreePath).not.toBe(two.worktreePath)
  })

  it("leaves every wider or other folder to the person's own answer", async () => {
    const { worktreePath } = await noFolder()
    mkdirSync(join(worktreePath, "inner"))
    mkdirSync(routineDir("r1"), { recursive: true })
    expect(launchIn(routineDir("r1"))).toContain("_trust-claude-worktree")
    for (const dir of [homedir(), sessionFoldersRoot(), dirname(sessionFoldersRoot()), join(worktreePath, "inner")])
      expect(launchIn(dir)).not.toContain("_trust-claude-worktree")
  })

  it("keeps home for somebody who picks it, and for a session that already runs there", async () => {
    const picked = await open({ dir: homedir() })
    expect(picked.worktreePath).toBe(realpathSync(homedir()))
    const before = await orch.openDirectoryTask({ dir: homedir(), noProject: true })
    expect(await orch.ensureWorktree(before.id)).toBe(realpathSync(homedir()))
    await orch.deleteTask(before.id)
    expect(existsSync(homedir())).toBe(true)
  })

  it("is a plain shell in the home folder when no engine was asked for", async () => {
    const shell = await open({ dir: homedir(), noProject: true, shell: true })
    expect(shell).toMatchObject({ noProject: true, worktreePath: realpathSync(homedir()) })
  })

  it("loses its folder with the session only when nothing is in it and nobody else uses it", async () => {
    const [empty, used, shared] = [await noFolder(), await noFolder(), await noFolder()]
    writeFileSync(join(used.worktreePath, "notes.md"), "mine")
    const { task: child } = await orch.spawnChildTask({ parentTaskId: shared.id, worktree: false })
    await orch.setArchived(empty.id, true)
    expect(existsSync(empty.worktreePath)).toBe(true)
    for (const task of [empty, used, shared]) await orch.deleteTask(task.id, { force: true })
    expect(existsSync(empty.worktreePath)).toBe(false)
    expect(existsSync(join(used.worktreePath, "notes.md"))).toBe(true)
    expect(existsSync(shared.worktreePath)).toBe(true)
    await orch.deleteTask(child.id)
    expect(existsSync(shared.worktreePath)).toBe(false)
  })

  it("gets its folder back when it was removed by hand", async () => {
    const task = await noFolder()
    rmSync(task.worktreePath, { recursive: true })
    await orch.ensureWorktree(task.id)
    expect(existsSync(task.worktreePath)).toBe(true)
  })

  it("is grouped and ordered with the others, and a move to a project and back keeps that", async () => {
    const [one, two] = [await noFolder(), await open({ dir: homedir(), noProject: true })]
    expect(one).toMatchObject({ noProject: true })
    const order = () => orch.listTasks().map((t) => t.id)
    const before = order()
    await orch.moveTask(before[0] as string, 1)
    expect(order()).toEqual([...before].reverse())
    const project = tmp("rove-own-folder-project-")
    addSavedRepo(project, { skipGate: true })
    await orch.moveTaskToProject(one.id, project)
    await orch.moveTaskToProject(one.id, null)
    expect(orch.getTask(one.id)).toMatchObject({ repo: two.repo, worktreePath: one.worktreePath, noProject: true })
  })

  it("never shows its path as its name, and what is made in it can become a project", async () => {
    const task = await noFolder()
    expect(worktreeRowLabel(task)).toBe("(new task)")
    expect(serializeTask(task).title).toBe("(new task)")
    await runAutoTitlePass(orch, async (dir) => `named from ${basename(dir)}`, "(new task)", "claude")
    expect(orch.getTask(task.id)?.title).toBe(`named from ${basename(task.worktreePath)}`)
    expect(pathRejection(join(task.worktreePath, "app"), "explicit")).toBeNull()
    expect(pathRejection(sessionFoldersRoot(), "explicit")).toBe("roveInternal")
  })
})
