import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { errorBody, toApiError } from "@sma1lboy/rove-api/cli/api/runtime/invoke.ts"
import { engineLaunchArgv } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { Orchestrator } from "@sma1lboy/rove-core/orchestrator/core.ts"
import { TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import { taskCwd } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

const REPO_INIT = path.resolve(__dirname, "./fixtures/repo-init.sh")

let tmpRoot: string
let repo: string
let prevHome: string | undefined
let store: TaskIndexStore
let orch: Orchestrator

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" })
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`)
  return r.stdout.trim()
}

function initRepo(dir: string): void {
  const r = spawnSync("bash", [REPO_INIT, dir], { encoding: "utf8" })
  if (r.status !== 0) throw new Error(`repo-init.sh failed: ${r.stderr}\n${r.stdout}`)
}

function commit(cwd: string, file: string): string {
  fs.writeFileSync(path.join(cwd, file), `${file}\n`)
  git(cwd, "add", file)
  git(cwd, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", file)
  return git(cwd, "rev-parse", "HEAD")
}

function checkoutRow(): Promise<Task> {
  return store.create({
    repo,
    title: "checkout",
    branch: "",
    worktreePath: repo,
    status: "backlog",
    kind: "dir",
    vendor: "claude",
  })
}

beforeEach(async () => {
  prevHome = process.env.ROVE_HOME_DIR
  tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "rove-spawn-child-")))
  const home = path.join(tmpRoot, "home")
  process.env.ROVE_HOME_DIR = home
  repo = path.join(tmpRoot, "repo")
  initRepo(repo)
  store = new TaskIndexStore({ homeDir: home })
  await store.load()
  orch = new Orchestrator({ store, worktrees: new GitWorktreeManager() })
})

afterEach(() => {
  orch.dispose()
  if (prevHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = prevHome
  fs.rmSync(tmpRoot, { recursive: true, force: true })
})

describe("worktree children", () => {
  test("a checkout session's child branches from its HEAD, with its own directory", async () => {
    const parent = await checkoutRow()
    const tip = commit(repo, "after-init.txt")

    const { task, parentDirty } = await orch.spawnChildTask({ parentTaskId: parent.id, worktree: true })

    expect(task.parentTaskId).toBe(parent.id)
    expect(task.sharesWorkspaceOf).toBeUndefined()
    expect(task.kind).toBe("task")
    expect(task.worktreePath).not.toBe(repo)
    expect(git(task.worktreePath, "rev-parse", "HEAD")).toBe(tip)
    expect(parentDirty).toBe(false)
  })

  test("a managed parent's child starts at the parent's current branch tip, not main's", async () => {
    const parent = await orch.createTask({ repo, title: "parent", vendor: "claude" })
    const parentDir = await orch.ensureWorktree(parent.id)
    const tip = commit(parentDir, "parent-work.txt")

    const { task } = await orch.spawnChildTask({ parentTaskId: parent.id, worktree: true })

    expect(git(task.worktreePath, "rev-parse", "HEAD")).toBe(tip)
    expect(task.branch).not.toBe(orch.getTask(parent.id)?.branch)
  })

  test("reports uncommitted work in the parent without carrying it", async () => {
    const parent = await checkoutRow()
    fs.writeFileSync(path.join(repo, "wip.txt"), "uncommitted\n")

    const { task, parentDirty } = await orch.spawnChildTask({ parentTaskId: parent.id, worktree: true })

    expect(parentDirty).toBe(true)
    expect(fs.existsSync(path.join(task.worktreePath, "wip.txt"))).toBe(false)
  })

  test("a dir task in a git subdirectory gets a worktree at the toplevel and the same relative cwd", async () => {
    fs.mkdirSync(path.join(repo, "packages", "app"), { recursive: true })
    const parent = await orch.openDirectoryTask({ dir: path.join(repo, "packages", "app") })

    const { task } = await orch.spawnChildTask({ parentTaskId: parent.id, worktree: true })

    expect(task.cwdSubpath).toBe(path.join("packages", "app"))
    expect(git(task.worktreePath, "rev-parse", "--show-toplevel")).toBe(fs.realpathSync(task.worktreePath))
    expect(taskCwd(task)).toBe(path.join(task.worktreePath, "packages", "app"))
  })

  test("a dir task outside any git repo fails NOT_A_GIT_REPO instead of sharing its directory", async () => {
    const plain = path.join(tmpRoot, "plain")
    fs.mkdirSync(plain)
    const parent = await orch.openDirectoryTask({ dir: plain })

    await expect(orch.spawnChildTask({ parentTaskId: parent.id, worktree: true })).rejects.toThrow(/NOT_A_GIT_REPO/)
    expect(store.list().filter((t) => t.parentTaskId === parent.id)).toEqual([])
  })

  test("a repo with no commits fails REPO_HAS_NO_COMMITS with a hint, not git's raw HEAD error", async () => {
    const empty = path.join(tmpRoot, "empty")
    fs.mkdirSync(empty)
    git(empty, "init", "-q")
    const parent = await orch.openDirectoryTask({ dir: empty })

    const err = await orch.spawnChildTask({ parentTaskId: parent.id, worktree: true }).catch((e: unknown) => e)
    expect(errorBody(toApiError(err))).toMatchObject({
      code: "REPO_HAS_NO_COMMITS",
      hint: expect.stringMatching(/git commit --allow-empty.*--no-worktree/),
    })
    expect(store.list().filter((t) => t.parentTaskId === parent.id)).toEqual([])
  })
})

describe("a lazy worktree child (what `add` creates)", () => {
  test("fixes its base at the parent's tip now and checks out only when entered", async () => {
    const parent = await orch.createTask({ repo, title: "parent", vendor: "claude" })
    const parentDir = await orch.ensureWorktree(parent.id)
    const tip = commit(parentDir, "parent-work.txt")

    const { task, parentDirty } = await orch.spawnChildTask({ parentTaskId: parent.id, worktree: true, lazy: true })
    expect(task.worktreePath).toBeFalsy()
    expect(parentDirty).toBe(false)
    commit(parentDir, "moved-on.txt")

    const dir = await orch.ensureWorktree(task.id)
    expect(git(dir, "rev-parse", "HEAD")).toBe(tip)
  })

  test("carries add's engine fields, group and branch onto the row", async () => {
    const parent = await checkoutRow()

    const { task } = await orch.spawnChildTask({
      parentTaskId: parent.id,
      worktree: true,
      lazy: true,
      model: "opus",
      modelEffort: "high",
      groupId: "round-1",
      branch: "feat/mine",
    })

    expect(task).toMatchObject({ model: "opus", modelEffort: "high", groupId: "round-1", branch: "feat/mine" })
  })
})

describe("createTask under a parent", () => {
  test("nests under the parent's top-level ancestor: children never nest", async () => {
    const root = await orch.createTask({ repo, title: "root", vendor: "claude" })
    const { task: child } = await orch.spawnChildTask({ parentTaskId: root.id, worktree: false })

    const sibling = await orch.createTask({ repo, title: "sibling", vendor: "claude", parentTaskId: child.id })

    expect(sibling.parentTaskId).toBe(root.id)
    expect(sibling.sharesWorkspaceOf).toBeUndefined()
  })

  test("a missing parent is refused before anything is created", async () => {
    const before = store.list().length

    const orphan = orch.createTask({ repo, title: "orphan", vendor: "claude", parentTaskId: toTaskId("nope") })
    await expect(orphan).rejects.toThrow()

    expect(store.list()).toHaveLength(before)
  })
})

describe("a worktree child whose checkout cannot be recorded", () => {
  test("leaves no row, directory or branch behind", async () => {
    const parent = await checkoutRow()
    const branchesBefore = git(repo, "branch", "--list")
    const update = store.update.bind(store)
    vi.spyOn(store, "update").mockImplementation((id, patch) => {
      if ("worktreePath" in patch && patch.worktreePath) return Promise.reject(new Error("disk full"))
      return update(id, patch)
    })

    await expect(orch.spawnChildTask({ parentTaskId: parent.id, worktree: true })).rejects.toThrow("disk full")

    expect(store.list().filter((t) => t.parentTaskId === parent.id)).toEqual([])
    expect(git(repo, "worktree", "list", "--porcelain").match(/^worktree /gm)).toHaveLength(1)
    expect(git(repo, "branch", "--list")).toBe(branchesBefore)
  })
})

describe("shared children", () => {
  test("a child of a checkout session shares the checkout as a dir row", async () => {
    const parent = await checkoutRow()

    const { task } = await orch.spawnChildTask({ parentTaskId: parent.id, worktree: false })

    expect(task.kind).toBe("dir")
    expect(task.sharesWorkspaceOf).toBe(parent.id)
    expect(task.worktreePath).toBe(repo)
    expect(task.parentTaskId).toBe(parent.id)
  })

  test("a child of a session whose files are on another computer says so too", async () => {
    const workspace = { backend: "remote" as const, machine: "far", path: "/home/bob/wt" }
    const parent = await store.create({
      repo,
      title: "far",
      branch: "",
      worktreePath: repo,
      status: "backlog",
      kind: "dir",
      vendor: "claude",
      workspace: workspace as never,
    })
    const { task } = await orch.spawnChildTask({ parentTaskId: parent.id, worktree: false })
    expect(task.workspace).toEqual(parent.workspace)
  })

  test("a child of an Ungrouped session stays in Ungrouped, under its parent", async () => {
    const plain = path.join(tmpRoot, "no-folder")
    fs.mkdirSync(plain)
    const parent = await orch.openDirectoryTask({ dir: plain, noProject: true })

    const { task } = await orch.spawnChildTask({ parentTaskId: parent.id, worktree: false })

    expect(task.noProject).toBe(true)
    expect(task.parentTaskId).toBe(parent.id)
  })

  test("a child of a managed task shares its worktree and branch", async () => {
    const parent = await orch.createTask({ repo, title: "parent", vendor: "claude" })
    const parentDir = await orch.ensureWorktree(parent.id)

    const { task } = await orch.spawnChildTask({ parentTaskId: parent.id, worktree: false })

    expect(task.kind).toBe("task")
    expect(task.worktreePath).toBe(parentDir)
    expect(task.branch).toBe(orch.getTask(parent.id)?.branch)
    expect(task.sharesWorkspaceOf).toBe(parent.id)
  })

  test("a new conversation keeps its parent's model and effort; another engine takes the nearest level", async () => {
    const parent = await orch.createTask({
      repo,
      title: "parent",
      vendor: "codex",
      model: "gpt-6",
      modelEffort: "ultra",
    })
    await orch.ensureWorktree(parent.id)
    const spawn = async (input: { vendor?: "claude" | "gemini"; model?: string; modelEffort?: string }) => {
      const { task } = await orch.spawnChildTask({ parentTaskId: parent.id, worktree: false, ...input })
      return [task.vendor, task.model, task.modelEffort]
    }
    expect(await spawn({})).toEqual(["codex", "gpt-6", "ultra"])
    expect(await spawn({ vendor: "claude" })).toEqual(["claude", undefined, "max"])
    expect(await spawn({ vendor: "gemini" })).toEqual(["gemini", undefined, undefined])
    expect(await spawn({ model: "gpt-5", modelEffort: "low" })).toEqual(["codex", "gpt-5", "low"])
    expect(await spawn({ model: "", modelEffort: "" })).toEqual(["codex", undefined, undefined])
  })

  test("a command that names its own model launches with that model alone", async () => {
    const parent = await orch.createTask({
      repo,
      title: "parent",
      vendor: "codex",
      model: "gpt-6",
      modelEffort: "ultra",
    })
    await orch.ensureWorktree(parent.id)
    const command = "codex -m gpt-x -c model_reasoning_effort=low"
    const { task: child } = await orch.spawnChildTask({
      parentTaskId: parent.id,
      worktree: false,
      vendor: "codex",
      command,
    })
    await orch.setCommand(parent.id, command, "codex")
    for (const task of [child, orch.getTask(parent.id) as Task]) {
      const { command, vendor, model, modelEffort: effort } = task
      const argv = engineLaunchArgv({ command, vendor, model, effort })
      expect(argv.filter((arg) => arg === "-m" || arg === "--model")).toEqual(["-m"])
      expect(argv.filter((arg) => arg.startsWith("model_reasoning_effort="))).toEqual(["model_reasoning_effort=low"])
    }
  })

  test("a conversation started from a child is its sibling, sharing the directory's owner", async () => {
    const owner = await checkoutRow()
    const { task: child } = await orch.spawnChildTask({ parentTaskId: owner.id, worktree: false })

    const { task: sibling } = await orch.spawnChildTask({ parentTaskId: child.id, worktree: false })

    expect(sibling.parentTaskId).toBe(owner.id)
    expect(sibling.sharesWorkspaceOf).toBe(owner.id)
  })

  test("a child with its own worktree hands its directory, not its place in the tree, to what it starts", async () => {
    const root = await checkoutRow()
    const { task: isolated } = await orch.spawnChildTask({ parentTaskId: root.id, worktree: true })

    const { task: sibling } = await orch.spawnChildTask({ parentTaskId: isolated.id, worktree: false })

    expect(sibling.parentTaskId).toBe(root.id)
    expect(sibling.sharesWorkspaceOf).toBe(isolated.id)
    expect(sibling.worktreePath).toBe(orch.getTask(isolated.id)?.worktreePath)
  })
})

describe("symlinked repos in the parent workspace", () => {
  let linked: string
  let parent: Task
  let parentDir: string

  beforeEach(async () => {
    linked = path.join(tmpRoot, "linked-repo")
    initRepo(linked)
    parent = await orch.createTask({ repo, title: "parent", vendor: "claude" })
    parentDir = await orch.ensureWorktree(parent.id)
    fs.symlinkSync(linked, path.join(parentDir, "linked"))
    fs.mkdirSync(path.join(tmpRoot, "plain"))
    fs.symlinkSync(path.join(tmpRoot, "plain"), path.join(parentDir, "plain-link"))
  })

  test("lists only top-level links to outside git checkouts, for a worktree child and a shared child", async () => {
    const worktreeChild = await orch.spawnChildTask({ parentTaskId: parent.id, worktree: true })
    const sharedChild = await orch.spawnChildTask({ parentTaskId: parent.id, worktree: false })

    expect(worktreeChild.sharedLinks).toEqual(["linked"])
    expect(sharedChild.sharedLinks).toEqual(["linked"])
  })

  test("--isolate-in cuts the worktree in the linked repo and reports nothing as shared", async () => {
    const { task, sharedLinks } = await orch.spawnChildTask({
      parentTaskId: parent.id,
      worktree: true,
      isolateIn: "linked",
    })

    expect(fs.realpathSync(task.repo)).toBe(fs.realpathSync(linked))
    expect(git(task.worktreePath, "rev-parse", "--git-common-dir")).toBe(path.join(fs.realpathSync(linked), ".git"))
    expect(sharedLinks).toEqual([])
  })

  test.each(["plain-link", "missing"])("--isolate-in naming %s fails NOT_A_LINKED_REPO", async (isolateIn) => {
    await expect(orch.spawnChildTask({ parentTaskId: parent.id, worktree: true, isolateIn })).rejects.toThrow(
      /NOT_A_LINKED_REPO/,
    )
  })
})
