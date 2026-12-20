import { execFileSync } from "node:child_process"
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
import type { Run } from "@sma1lboy/rove-core/orchestrator/workspace/layerfs.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const BIN = "/opt/layerfs/target/debug/layerfs"
const LAYERFS_NAME = /^[a-z0-9](?:[a-z0-9_.-]{0,61}[a-z0-9])?$/

function refuse(error: string, message: string): never {
  throw new Error(JSON.stringify({ error, message }))
}

class FakeLayerfs {
  readonly calls: string[] = []
  readonly busy = new Set<string>()
  readonly mounts = new Map<string, { branch: string; dir: string; dirty: boolean }>()
  readonly forks: string[][] = []
  stores = new Set<string>()
  imported: string | undefined
  private commits = 0
  private heads = new Map<string, string>()

  constructor(private readonly box: string) {}

  run: Run = async (file, args) => {
    if (file === "git") return git(...args)
    if (file !== BIN) throw new Error(`unexpected ${file}`)
    expect(args.slice(-3)).toEqual(["--caller", "rove", "--json"])
    return JSON.stringify(this.call(args.slice(0, -3)))
  }

  private call([family, call, ...rest]: readonly string[]): unknown {
    this.calls.push(`${family} ${call}`)
    switch (`${family} ${call}`) {
      case "store get":
        return this.stores.has(rest[0] as string) ? {} : refuse("NotFound", "no Store")
      case "store create":
        this.stores.add(rest[0] as string)
        return { ok: true }
      case "project get":
        return this.imported ? { state: "ready" } : refuse("NotFound", "no project")
      case "project init":
        this.imported = rest[0]
        fs.cpSync(rest[1] as string, this.box, { recursive: true })
        return { commit: "c0" }
      case "branch fork":
        expect(rest[1]).toMatch(LAYERFS_NAME)
        this.forks.push([...rest])
        return { commit: "c0" }
      case "workspace mount": {
        const dir = rest[rest.indexOf("--path") + 1] as string
        fs.cpSync(this.box, dir, { recursive: true })
        const name = rest[rest.indexOf("--name") + 1] as string
        if (!LAYERFS_NAME.test(name))
          return refuse("InvalidInput", `workspace name \`${name}\` must be 1-63 lowercase letters`)
        const ws = `host:${name}`
        this.mounts.set(ws, { branch: rest[1] as string, dir, dirty: false })
        return { workspace: ws, path: dir }
      }
      case "workspace unmount": {
        const m = this.mounts.get(rest[0] as string)
        if (!m) return refuse("NotFound", "no Workspace")
        if (this.busy.has(m.dir)) return refuse("Busy", "kernel reported the mount busy")
        if (m.dirty && !rest.includes("--discard")) return refuse("Dirty", "1 uncommitted change(s)")
        fs.rmSync(m.dir, { recursive: true })
        fs.mkdirSync(m.dir)
        this.mounts.delete(rest[0] as string)
        return { ok: true }
      }
      case "workspace commit": {
        const ws = rest[0] as string
        const m = this.mounts.get(ws) as { dirty: boolean }
        const head = this.heads.get(ws)
        if (!m.dirty && head) return { commit: head, unchanged: true }
        m.dirty = false
        this.heads.set(ws, `c${++this.commits}`)
        return { commit: this.heads.get(ws) }
      }
      case "workspace status": {
        const m = this.mounts.get(rest[0] as string)
        return { changes: m?.dirty ? [{ path: "/a.txt", change: "modified" }] : [] }
      }
      default:
        throw new Error(`unexpected layerfs ${family} ${call}`)
    }
  }

  dirty(): void {
    for (const m of this.mounts.values()) m.dirty = true
  }
}

function git(...args: string[]): string {
  return execFileSync("git", args, { encoding: "utf8", stdio: "pipe" })
}

function commit(repo: string, message: string): void {
  git("-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", message)
}

let tmp: string
let repo: string
let fake: FakeLayerfs
let config: string | undefined
let store: TaskIndexStore
let orch: Orchestrator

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
  const worktrees = new GitWorktreeManager()
  const layerfs = new LayerfsBackend({ run: fake.run, configPath: () => config, platform: "linux" })
  const workspaces = new WorkspaceRegistry([new GitWorktreeBackend(worktrees), new BorrowedBackend(), layerfs])
  orch = new Orchestrator({ store, worktrees, workspaces })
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

  it("host-mounts the task at its own path on its git branch, importing a clean clone once", async () => {
    const { dir } = await layerfsTask()
    await layerfsTask()
    expect(fake.calls.filter((c) => c === "project init")).toHaveLength(1)
    expect([...fake.stores]).toEqual(["rove"])
    expect(fs.existsSync(path.join(tmp, "imported", "ignored.log"))).toBe(false)
    expect(git("-C", dir, "branch", "--show-current").trim()).toBe("feat")
    expect(fs.readdirSync(dir).filter((f) => f.startsWith(".rove"))).toEqual([])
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

  it("refuses a rewind while a terminal runs in the directory, and keeps the mount", async () => {
    const { id, dir } = await layerfsTask()
    await orch.takeCheckpoint(id)
    fake.busy.add(dir)
    await expect(orch.rewindToCheckpoint(id, 1)).rejects.toThrow(/^WORKSPACE_BUSY: /)
    expect(fake.mounts.size).toBe(1)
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

  it("exports the task's git branch into the host repo", async () => {
    const { id, dir } = await layerfsTask()
    commit(dir, "work")
    const out = await orch.exportBranch(id)
    expect(out.branch).toBe("feat")
    expect(git("-C", repo, "log", "-1", "--format=%s", "feat").trim()).toBe("work")
  })
})
