import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { Orchestrator } from "@sma1lboy/rove-core/orchestrator/core.ts"
import { TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import {
  BorrowedBackend,
  GitWorktreeBackend,
  LayerfsBackend,
  WorkspaceRegistry,
} from "@sma1lboy/rove-core/orchestrator/workspace/index.ts"
import { type LayerfsDeps, tryRead } from "@sma1lboy/rove-core/orchestrator/workspace/layerfs.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { BIN, FakeLayerfs, git, refuse } from "./fake-layerfs.ts"

function commit(repo: string, message: string): void {
  git("-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", message)
}

let tmp: string
let repo: string
let fake: FakeLayerfs
let config: string | undefined
let store: TaskIndexStore
let orch: Orchestrator

function orchestrator(deps: LayerfsDeps): Orchestrator {
  const worktrees = new GitWorktreeManager()
  const layerfs = new LayerfsBackend({ run: fake.run, configPath: () => config, statusTimeoutMs: 200, ...deps })
  const workspaces = new WorkspaceRegistry([new GitWorktreeBackend(worktrees), new BorrowedBackend(), layerfs])
  return new Orchestrator({ store, worktrees, workspaces })
}

beforeEach(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rove-layerfs-"))
  repo = path.join(tmp, "repo")
  fs.mkdirSync(repo)
  git("-C", repo, "init", "-q", "-b", "main")
  commit(repo, "first")
  fs.writeFileSync(path.join(repo, "ignored.log"), "not in git\n")
  config = path.join(tmp, "layerfs.env")
  fs.writeFileSync(config, `LAYERFS_BIN=${BIN}\nexport LAYERFS_ROOT=/home/u/lfs\n`)
  fake = new FakeLayerfs(path.join(tmp, "imported"))
  vi.stubEnv("ROVE_HOME_DIR", path.join(tmp, "home"))
  store = new TaskIndexStore({ homeDir: path.join(tmp, "home") })
  await store.load()
  orch = orchestrator({ platform: "linux", tryRead: () => Promise.reject(new Error("only macOS needs this")) })
})

afterEach(() => {
  orch.dispose()
  vi.unstubAllEnvs()
  fs.rmSync(tmp, { recursive: true, force: true })
})

async function layerfsTask(): Promise<{ id: string; dir: string }> {
  const task = await orch.createTask({ repo, title: "lfs", branch: "feat", workspace: { backend: "layerfs" } })
  return { id: String(task.id), dir: await orch.ensureWorktree(task.id) }
}

describe("layerfs workspace backend", () => {
  it("refuses to create a task while the experimental flag is unset, leaving no row", async () => {
    config = undefined
    await expect(orch.createTask({ repo, title: "x", workspace: { backend: "layerfs" } })).rejects.toThrow(
      /^LAYERFS_UNAVAILABLE: .*experimental\.layerfs/,
    )
    expect(store.list()).toHaveLength(0)
  })

  it("refuses a LayerFS 1.x env file by naming LAYERFS_BIN, leaving no row", async () => {
    fs.writeFileSync(config as string, "LAYERFS_CLI=/opt/cli.js\nLAYERFS_NODE=/usr/bin/node\n")
    await expect(orch.createTask({ repo, title: "x", workspace: { backend: "layerfs" } })).rejects.toThrow(
      /^LAYERFS_UNAVAILABLE: .*LAYERFS_BIN/,
    )
    expect(store.list()).toHaveLength(0)
  })

  it.each([
    ["darwin", "25.6.0", null],
    ["linux", "6.8.0", null],
    ["darwin", "24.1.0", /^LAYERFS_UNAVAILABLE: .*macOS 26/],
    ["win32", "10.0.0", /^LAYERFS_UNAVAILABLE: .*win32/],
  ] as const)("on %s %s, mounts or is refused up front", async (platform, osRelease, refused) => {
    const backend = new LayerfsBackend({ run: fake.run, configPath: () => config, platform, osRelease })
    if (refused) await expect(backend.preflight()).rejects.toThrow(refused)
    else await expect(backend.preflight()).resolves.toBeUndefined()
  })

  it("host-mounts the task at its own path on its git branch, importing a clean clone once", async () => {
    const { dir } = await layerfsTask()
    await layerfsTask()
    expect(fake.calls.filter((c) => c === "project init")).toHaveLength(1)
    expect([...fake.stores]).toEqual(["rove"])
    expect(fs.existsSync(path.join(tmp, "imported", "ignored.log"))).toBe(false)
    expect(git("-C", dir, "branch", "--show-current").trim()).toBe("feat")
    expect(fs.readdirSync(dir).filter((f) => f.startsWith(".rove"))).toEqual([])
  })

  it("imports a repo once when its first two sessions start together", async () => {
    const make = (branch: string) => orch.createTask({ repo, title: branch, branch, workspace: { backend: "layerfs" } })
    const tasks = [await make("one"), await make("two")]
    const dirs = await Promise.all(tasks.map((t) => orch.ensureWorktree(t.id)))
    expect(fake.calls.filter((c) => c === "project init")).toHaveLength(1)
    expect(dirs.map((d) => git("-C", d, "branch", "--show-current").trim())).toEqual(["one", "two"])
  })

  it("imports again for the next session when the first import failed", async () => {
    const init = vi.spyOn(fake, "beforeInit").mockImplementationOnce(() => refuse("Unavailable", "disk full"))
    await expect(layerfsTask()).rejects.toThrow(/disk full/)
    init.mockRestore()
    const { dir } = await layerfsTask()
    expect(fs.existsSync(path.join(dir, ".git"))).toBe(true)
  })

  it("hides what the repo hides through .git/info/exclude, also in a repo imported before", async () => {
    await layerfsTask()
    fs.writeFileSync(path.join(repo, ".git/info/exclude"), "scratch\n")
    const { dir } = await layerfsTask()
    fs.writeFileSync(path.join(dir, "scratch"), "x")
    expect(git("-C", dir, "status", "--porcelain")).toBe("")
  })

  describe("dependencies installed in the repo", () => {
    const write = (rel: string, text = "x"): void => {
      fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true })
      fs.writeFileSync(path.join(repo, rel), text)
    }

    beforeEach(() => {
      write(".gitignore", "node_modules\ntarget\n")
      git("-C", repo, "add", ".gitignore")
      commit(repo, "ignore")
      write("node_modules/dep/index.js")
      write("packages/a/node_modules/dep/index.js")
      write("packages/a/keep.txt")
      git("-C", repo, "add", "packages/a/keep.txt")
      commit(repo, "package")
      write("target/debug/app")
    })

    it("are in every session from the start, without build output and without showing in git", async () => {
      const first = await layerfsTask()
      const second = await layerfsTask()
      for (const { dir } of [first, second]) {
        expect(fs.existsSync(path.join(dir, "node_modules/dep/index.js"))).toBe(true)
        expect(fs.existsSync(path.join(dir, "packages/a/node_modules/dep/index.js"))).toBe(true)
        expect(fs.existsSync(path.join(dir, "target"))).toBe(false)
        expect(git("-C", dir, "status", "--porcelain")).toBe("")
      }
    })

    it("are exactly the folders .rove/clone-dirs names, when the repo has one", async () => {
      write(".rove/clone-dirs", "target\n")
      git("-C", repo, "add", "-f", ".rove/clone-dirs")
      commit(repo, "clone-dirs")
      const { dir } = await layerfsTask()
      expect(fs.existsSync(path.join(dir, "target/debug/app"))).toBe(true)
      expect(fs.existsSync(path.join(dir, "node_modules"))).toBe(false)
    })

    it("stay out when cloning ignored folders is turned off", async () => {
      const config = path.join(tmp, "home/.config/rove")
      fs.mkdirSync(config, { recursive: true })
      fs.writeFileSync(path.join(config, "state.json"), JSON.stringify({ "worktree.cloneIgnored": false }))
      const { dir } = await layerfsTask()
      expect(fs.existsSync(path.join(dir, "node_modules"))).toBe(false)
    })

    it.skipIf(process.getuid?.() === 0)("leave out a folder that cannot be copied whole, and still mount", async () => {
      fs.chmodSync(path.join(repo, "node_modules/dep/index.js"), 0o000)
      const { dir } = await layerfsTask()
      expect(fs.existsSync(path.join(dir, "node_modules"))).toBe(false)
      expect(fs.existsSync(path.join(dir, "packages/a/node_modules/dep/index.js"))).toBe(true)
    })
  })

  it("mounts and rewinds a task whose worktree name LayerFS would refuse as a name", async () => {
    const worktreeName = `_My.Fix_${"x".repeat(60)}`
    const task = await orch.createTask({ repo, title: "x", worktreeName, workspace: { backend: "layerfs" } })
    const dir = await orch.ensureWorktree(task.id)
    expect(path.basename(dir)).toBe(worktreeName)
    await orch.takeCheckpoint(String(task.id))
    await orch.rewindToCheckpoint(String(task.id), 1)
    expect(fake.mounts.size).toBe(1)
  })

  it("starts a task on a commit made after the repo was imported", async () => {
    await layerfsTask()
    commit(repo, "later")
    const task = await orch.createTask({
      repo,
      title: "new",
      branch: "later",
      baseRef: "main",
      workspace: { backend: "layerfs" },
    })
    const dir = await orch.ensureWorktree(task.id)
    expect(git("-C", dir, "log", "-1", "--format=%s").trim()).toBe("later")
  })

  it("checkpoints through LayerFS commits and skips an unchanged tree", async () => {
    const { id } = await layerfsTask()
    expect(orch.canCheckpoint(id)).toBe(true)
    expect(await orch.takeCheckpoint(id)).toMatchObject({ created: true, checkpoint: { n: 1, commit: "c1" } })
    expect(await orch.takeCheckpoint(id)).toMatchObject({ created: false, checkpoint: { n: 1 } })
    fake.dirty()
    expect(await orch.takeCheckpoint(id)).toMatchObject({ created: true, checkpoint: { n: 2, commit: "c2" } })
    expect((await orch.listCheckpoints(id)).map((c) => c.n)).toEqual([1, 2])
  })

  it("rewinds onto a fork at the checkpoint, mounted again at the same path", async () => {
    const { id, dir } = await layerfsTask()
    await orch.takeCheckpoint(id)
    fake.dirty()
    const result = await orch.rewindToCheckpoint(id, 1)
    expect(result).toMatchObject({ target: { n: 1 }, undo: { n: 2 } })
    expect(fake.forks.at(-1)).toEqual([
      expect.any(String),
      expect.stringMatching(/-r[0-9a-z]+$/),
      expect.any(String),
      "--at",
      "c1",
    ])
    expect([...fake.mounts.values()]).toEqual([{ branch: expect.stringMatching(/-r[0-9a-z]+$/), dir, dirty: false }])
  })

  it("undoes a rewind by rewinding to the checkpoint it took first", async () => {
    const { id, dir } = await layerfsTask()
    fs.writeFileSync(path.join(dir, "a.txt"), "one")
    fake.dirty()
    await orch.takeCheckpoint(id)
    fs.writeFileSync(path.join(dir, "a.txt"), "two")
    fake.dirty()
    const { undo } = await orch.rewindToCheckpoint(id, 1)
    expect(fs.readFileSync(path.join(dir, "a.txt"), "utf8")).toBe("one")
    await orch.rewindToCheckpoint(id, undo.n)
    expect(fs.readFileSync(path.join(dir, "a.txt"), "utf8")).toBe("two")
  })

  it("names the checkpoint a rewound session shows, not the newest one, when it remounts", async () => {
    const { id, dir } = await layerfsTask()
    fs.writeFileSync(path.join(dir, "a.txt"), "one")
    fake.dirty()
    await orch.takeCheckpoint(id)
    fs.writeFileSync(path.join(dir, "a.txt"), "two")
    fake.dirty()
    await orch.rewindToCheckpoint(id, 1)
    fake.crash()
    expect(await orch.remountWorkspace(id)).toEqual({ checkpoint: 1 })
    expect(fs.readFileSync(path.join(dir, "a.txt"), "utf8")).toBe("one")
  })

  it("refuses a rewind while a terminal runs in the directory, and keeps the mount", async () => {
    const { id, dir } = await layerfsTask()
    await orch.takeCheckpoint(id)
    fake.busy.add(dir)
    await expect(orch.rewindToCheckpoint(id, 1)).rejects.toThrow(/^WORKSPACE_BUSY: /)
    expect(fake.mounts.size).toBe(1)
  })

  it.each(["crash", "reboot"] as const)(
    "after a LayerFS %s, entering the task remounts its last checkpoint",
    async (end) => {
      const { id, dir } = await layerfsTask()
      fs.writeFileSync(path.join(dir, "kept.txt"), "1")
      fake.dirty()
      await orch.takeCheckpoint(id)
      fs.writeFileSync(path.join(dir, "lost.txt"), "1")
      fake[end]()
      expect(await orch.ensureWorktree(id)).toBe(dir)
      expect(fs.existsSync(path.join(dir, "kept.txt"))).toBe(true)
      expect(fs.existsSync(path.join(dir, "lost.txt"))).toBe(false)
      expect((await orch.listCheckpoints(id)).map((c) => c.n)).toEqual([1])
      expect(fake.mounts.size).toBe(1)
    },
  )

  it("brings a task that never took a checkpoint back on its own branch, not on the first import", async () => {
    commit(repo, "later")
    const { id, dir } = await layerfsTask()
    fake.crash()
    await orch.ensureWorktree(id)
    expect(git("-C", dir, "branch", "--show-current").trim()).toBe("feat")
    expect(git("-C", dir, "log", "-1", "--format=%s").trim()).toBe("later")
  })

  it("says which checkpoint a remount came back to, and says nothing while the mount is alive", async () => {
    const { id } = await layerfsTask()
    await orch.takeCheckpoint(id)
    expect(await orch.remountWorkspace(id)).toBeNull()
    fake.crash()
    expect(await orch.remountWorkspace(id)).toEqual({ checkpoint: 1 })
    expect(await orch.remountWorkspace(id)).toBeNull()
  })

  it("remounts before a checkpoint, a rewind or an export, instead of failing on the dead mount", async () => {
    const { id } = await layerfsTask()
    await orch.takeCheckpoint(id)
    fake.crash()
    expect((await orch.takeCheckpoint(id)).checkpoint.n).toBe(1)
    fake.crash()
    expect(await orch.rewindToCheckpoint(id, 1)).toMatchObject({ target: { n: 1 } })
    fake.crash()
    await expect(orch.exportBranch(id)).resolves.toMatchObject({ branch: "feat" })
  })

  it("mounts once when several callers find the mount dead together", async () => {
    const { id } = await layerfsTask()
    await orch.takeCheckpoint(id)
    fake.crash()
    const before = fake.calls.filter((c) => c === "workspace mount").length
    await Promise.all([orch.remountWorkspace(id), orch.remountWorkspace(id), orch.takeCheckpoint(id)])
    expect(fake.calls.filter((c) => c === "workspace mount").length - before).toBe(1)
  })

  it.each(["crash", "reboot"] as const)("deletes a task after a LayerFS %s without asking for force", async (end) => {
    const { id, dir } = await layerfsTask()
    await orch.takeCheckpoint(id)
    fake[end]()
    await orch.deleteTask(id)
    expect(fs.existsSync(dir)).toBe(false)
    expect(store.get(id)).toBeUndefined()
  })

  it("keeps the task and its checkpoints when the remount is refused", async () => {
    const { id, dir } = await layerfsTask()
    await orch.takeCheckpoint(id)
    fake.reboot()
    fs.writeFileSync(path.join(dir, "stray.txt"), "written after the reboot")
    await expect(orch.ensureWorktree(id)).rejects.toThrow(/not empty/)
    expect(store.get(id)?.worktreePath).toBe(dir)
    expect(fs.existsSync(path.join(dir, "stray.txt"))).toBe(true)
  })

  it("refuses to delete unsaved work up front, then unmounts and removes the directory", async () => {
    const { id, dir } = await layerfsTask()
    fake.dirty()
    await expect(orch.deleteTask(id)).rejects.toThrow(/uncommitted|untracked/)
    expect(store.get(id)?.deletion).toBeUndefined()
    await orch.takeCheckpoint(id)
    await orch.deleteTask(id)
    expect(fake.mounts.size).toBe(0)
    expect(fs.existsSync(dir)).toBe(false)
    expect(fs.readdirSync(path.dirname(dir)).filter((f) => f.includes("rove-layerfs"))).toEqual([])
    expect(store.get(id)).toBeUndefined()
  })

  it("reports a state file it cannot read, instead of opening the session on an empty folder", async () => {
    const { id, dir } = await layerfsTask()
    const state = path.join(path.dirname(dir), `.${path.basename(dir)}.rove-layerfs.json`)
    fs.writeFileSync(state, '{"project":"rove/')
    fake.reboot()
    await expect(orch.ensureWorktree(id)).rejects.toThrow(/LAYERFS_STATE_UNREADABLE: .*rove-layerfs\.json/)
    await expect(orch.deleteTask(id)).rejects.toThrow(/LAYERFS_STATE_UNREADABLE/)
    await orch.deleteTask(id, { force: true })
    expect(store.get(id)).toBeUndefined()
  })

  describe("on a Mac that has not allowed network volumes", () => {
    const hang = () => tryRead(path.join(tmp, "pid"), 200, ["/bin/sh", "-c", 'echo $$ > "$0"; exec sleep 60'])
    const hung = () => Number(fs.readFileSync(path.join(tmp, "pid"), "utf8"))
    const mac = (read: LayerfsDeps["tryRead"]) => {
      orch.dispose()
      orch = orchestrator({ platform: "darwin", osRelease: "26.3.0", tryRead: read })
    }

    it("a new session says what to allow, and leaves no mount and no stuck process", async () => {
      mac(hang)
      await expect(layerfsTask()).rejects.toThrow(/LAYERFS_NO_ACCESS.*Files & Folders/)
      expect(fake.mounts.size).toBe(0)
      expect(() => process.kill(hung(), 0)).toThrow(/ESRCH/)
    })

    it("a remount says so too, and comes back by itself once it is allowed", async () => {
      let allowed = true
      mac((dir) => (allowed ? tryRead(dir, 5000) : hang()))
      const { id, dir } = await layerfsTask()
      fake.crash()
      allowed = false
      await expect(orch.remountWorkspace(id)).rejects.toThrow(/LAYERFS_NO_ACCESS/)
      expect(fake.mounts.size).toBe(0)
      allowed = true
      expect(await orch.remountWorkspace(id)).toEqual({})
      expect(git("-C", dir, "branch", "--show-current").trim()).toBe("feat")
    })
  })

  it("gives up on a status call that never answers, and works again afterwards", async () => {
    const { id } = await layerfsTask()
    fake.holds.set("workspace status", new Promise(() => {}))
    await expect(orch.takeCheckpoint(id)).rejects.toThrow(/LAYERFS_TIMEOUT/)
    fake.holds.clear()
    expect(await orch.takeCheckpoint(id)).toMatchObject({ checkpoint: { n: 1 } })
  })

  it("a forced delete that arrives during a rewind waits for it, then unmounts the folder it mounted", async () => {
    const { id } = await layerfsTask()
    await orch.takeCheckpoint(id)
    const hold = Promise.withResolvers<void>()
    fake.holds.set("workspace unmount", hold.promise)
    const done: string[] = []
    const rewind = orch.rewindToCheckpoint(id, 1).then(() => done.push("rewind"))
    await vi.waitFor(() => expect(fake.forks.at(-1)).toContain("--at"))
    const gone = orch.deleteTask(id, { force: true }).then(() => done.push("delete"))
    hold.resolve()
    await Promise.all([rewind, gone])
    expect(done).toEqual(["rewind", "delete"])
    expect(fake.mounts.size).toBe(0)
    expect(store.get(id)).toBeUndefined()
  })

  it("exports the task's git branch into the host repo", async () => {
    const { id, dir } = await layerfsTask()
    commit(dir, "work")
    const out = await orch.exportBranch(id)
    expect(out.branch).toBe("feat")
    expect(git("-C", repo, "log", "-1", "--format=%s", "feat").trim()).toBe("work")
  })
})
