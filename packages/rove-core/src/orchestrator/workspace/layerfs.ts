import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { promises as fs, readFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { getPersistedString } from "@sma1lboy/rove-core/state/repos/repos.ts"
import type {
  CheckpointRecord,
  TakeCheckpointResult,
} from "@sma1lboy/rove-daemon/daemon/contracts/checkpoint-contracts.ts"
import { WORKSPACE_CAPABILITIES } from "@sma1lboy/rove-daemon/workspace.ts"
import { worktreePathFor } from "../worktree/paths.ts"
import type {
  DisposeTarget,
  MaterializeSpec,
  WorkspaceBackend,
  WorkspaceCheckpointer,
  WorkspaceHandle,
} from "./types.ts"

export const LAYERFS_CONFIG_KEY = "experimental.layerfs"
const DEFAULT_STORE = "rove"
const CALLER = "rove"

export type Run = (file: string, args: readonly string[], env?: NodeJS.ProcessEnv) => Promise<string>

const execRun: Run = async (file, args, env) => {
  try {
    const { stdout } = await promisify(execFile)(file, [...args], {
      maxBuffer: 64 * 1024 * 1024,
      ...(env ? { env } : {}),
    })
    return stdout
  } catch (err) {
    const e = err as { stderr?: string; stdout?: string; message: string }
    throw new Error((e.stderr?.trim() || e.stdout?.trim() || e.message).slice(0, 2000))
  }
}

export function parseLayerfsEnv(text: string): Record<string, string> {
  const env: Record<string, string> = {}
  for (const line of text.split("\n")) {
    const m = /^\s*(?:export\s+)?([A-Z_][A-Z0-9_]*)=(.*)$/.exec(line)
    if (m) env[m[1] as string] = (m[2] as string).trim().replace(/^(["'])(.*)\1$/, "$2")
  }
  return env
}

interface LayerfsState {
  project: string
  ws: string
  branch: string
  checkpoints: CheckpointRecord[]
}

export interface LayerfsDeps {
  readonly run?: Run
  readonly configPath?: () => string | undefined
  readonly platform?: NodeJS.Platform
}

function stateFile(dir: string): string {
  return path.join(path.dirname(dir), `.${path.basename(dir)}.rove-layerfs.json`)
}

function refusal(err: unknown): string | undefined {
  return /"error":"(\w+)"/.exec((err as Error).message)?.[1]
}

export class LayerfsBackend implements WorkspaceBackend {
  readonly id = "layerfs"
  readonly capabilities = WORKSPACE_CAPABILITIES.layerfs
  private readonly run: Run
  private readonly configPath: () => string | undefined
  private readonly platform: NodeJS.Platform

  constructor(deps: LayerfsDeps = {}) {
    this.run = deps.run ?? execRun
    this.configPath = deps.configPath ?? (() => getPersistedString(LAYERFS_CONFIG_KEY))
    this.platform = deps.platform ?? process.platform
  }

  async preflight(): Promise<void> {
    this.env()
  }

  private env(): Record<string, string> {
    if (this.platform !== "linux") throw unavailable(`it runs on Linux only, not ${this.platform}`)
    const file = this.configPath()
    if (!file) throw unavailable(`set ${LAYERFS_CONFIG_KEY} in state.json to a LayerFS env file`)
    let env: Record<string, string>
    try {
      env = parseLayerfsEnv(readFileSync(file, "utf8"))
    } catch (err) {
      throw unavailable(`cannot read ${file}: ${(err as Error).message}`)
    }
    if (!env.LAYERFS_BIN) throw unavailable(`${file} does not set LAYERFS_BIN (the LayerFS 2 \`layerfs\` command)`)
    return env
  }

  private store(): string {
    return this.env().LAYERFS_STORE || DEFAULT_STORE
  }

  private async lfs(...args: string[]): Promise<Record<string, unknown>> {
    const { LAYERFS_BIN, LAYERFS_STORE: _store, ...rest } = this.env()
    const out = await this.run(LAYERFS_BIN as string, [...args, "--caller", CALLER, "--json"], {
      ...process.env,
      ...rest,
    })
    return out.trim() ? (JSON.parse(out) as Record<string, unknown>) : {}
  }

  private async ensureProject(repo: string): Promise<string> {
    const store = this.store()
    const project = `${store}/rove-${createHash("sha1").update(repo).digest("hex").slice(0, 12)}`
    try {
      await this.lfs("project", "get", project)
      return project
    } catch (err) {
      if (refusal(err) !== "NotFound") throw err
    }
    try {
      await this.lfs("store", "get", store)
    } catch (err) {
      if (refusal(err) !== "NotFound") throw err
      await this.lfs("store", "create", store)
    }
    const clone = await fs.mkdtemp(path.join(os.tmpdir(), "rove-layerfs-import-"))
    try {
      await this.run("git", ["clone", "-q", repo, clone])
      await this.lfs("project", "init", project, clone)
    } finally {
      await fs.rm(clone, { recursive: true, force: true })
    }
    return project
  }

  async materialize(spec: MaterializeSpec): Promise<WorkspaceHandle> {
    if (spec.forkFrom || spec.path) throw unavailable("a layerfs task cannot be forked or borrow a directory")
    this.env()
    const dir = worktreePathFor(spec.repo, spec.slug)
    const project = await this.ensureProject(spec.repo)
    const branch = `${layerfsName(spec.slug)}-${Date.now().toString(36)}`
    await this.lfs("branch", "fork", project, branch)
    const s: LayerfsState = { project, ws: "", branch, checkpoints: [] }
    try {
      await this.mount(s, dir)
      const commit = (
        await this.run("git", ["-C", spec.repo, "rev-parse", "--verify", `${spec.baseRef ?? "HEAD"}^{commit}`])
      ).trim()
      await this.run("git", ["-C", dir, "fetch", "-q", spec.repo, commit])
      await this.run("git", ["-C", dir, "checkout", "-q", "-b", spec.branch, commit])
      await this.save(dir, s)
    } catch (err) {
      await this.teardown(s, dir, true).catch(() => {})
      throw err
    }
    return { backend: this.id, path: dir, ref: `${project}:${branch}` }
  }

  private async mount(s: LayerfsState, dir: string): Promise<void> {
    await fs.mkdir(dir, { recursive: true })
    const reply = (await this.lfs(
      "workspace",
      "mount",
      s.project,
      s.branch,
      "--host",
      "--path",
      dir,
      "--name",
      s.branch,
    )) as {
      workspace: string
    }
    s.ws = reply.workspace
  }

  private async unmount(s: LayerfsState, dir: string, discard: boolean): Promise<void> {
    try {
      await this.lfs("workspace", "unmount", s.ws, ...(discard ? ["--discard"] : []))
    } catch (err) {
      const code = refusal(err)
      if (code === "Busy") {
        throw new Error(`WORKSPACE_BUSY: a process still runs in ${dir}; close the task's terminals first`)
      }
      if (code === "Dirty") {
        throw new Error(`WORKSPACE_DIRTY: LayerFS has uncommitted changes in ${dir}; checkpoint first, or force`)
      }
      throw err
    }
  }

  private async teardown(s: LayerfsState, dir: string, discard: boolean): Promise<void> {
    if (s.ws) await this.unmount(s, dir, discard)
    await fs.rm(stateFile(dir), { force: true })
    await fs.rmdir(dir).catch(() => {})
  }

  async dispose(target: DisposeTarget, opts: Parameters<WorkspaceBackend["dispose"]>[1]): Promise<void> {
    const s = await this.load(target.path).catch(() => undefined)
    if (!s) {
      await fs.rmdir(target.path).catch(() => {})
      return
    }
    await this.teardown(s, target.path, opts.force === true)
  }

  async dirtyPaths(dir: string): Promise<readonly string[]> {
    const s = await this.load(dir).catch(() => undefined)
    if (!s?.ws) return []
    const { changes } = (await this.lfs("workspace", "status", s.ws)) as { changes?: { path: string }[] }
    return (changes ?? []).map((c) => c.path.replace(/^\//, ""))
  }

  readonly checkpoints: WorkspaceCheckpointer = {
    take: (dir, opts) => this.take(dir, opts?.tabId),
    list: async (dir) => (await this.load(dir)).checkpoints,
    rewind: async (dir, { to: n, who }) => {
      if (who !== undefined) throw new Error("REWIND_UNSUPPORTED: this workspace can only go back as a whole")
      const s = await this.load(dir)
      const target = s.checkpoints.find((c) => c.n === n)
      if (!target) throw new Error(`CHECKPOINT_NOT_FOUND: checkpoint ${n} does not exist`)
      const undo = (await this.take(dir)).checkpoint
      const after = await this.load(dir)
      const fork = `${after.branch.replace(/-r[0-9a-z]+$/, "")}-r${Date.now().toString(36)}`
      await this.lfs("branch", "fork", after.project, fork, after.branch, "--at", target.commit)
      await this.unmount(after, dir, true)
      after.branch = fork
      await this.mount(after, dir)
      await this.save(dir, after)
      return { target, undo, uncaptured: [] }
    },
  }

  private async take(dir: string, tabId?: string): Promise<TakeCheckpointResult> {
    const s = await this.load(dir)
    const latest = s.checkpoints.at(-1)
    const reply = (await this.lfs("workspace", "commit", s.ws, "-m", "rove checkpoint")) as {
      commit: string
      unchanged?: boolean
    }
    if (latest && reply.unchanged) return { created: false, checkpoint: latest }
    const checkpoint: CheckpointRecord = {
      n: (latest?.n ?? 0) + 1,
      ref: `layerfs:${s.project}:${s.branch}`,
      commit: reply.commit,
      tree: reply.commit,
      at: new Date().toISOString(),
      ...(tabId ? { tabId } : {}),
    }
    s.checkpoints.push(checkpoint)
    await this.save(dir, s)
    return { created: true, checkpoint, uncaptured: [] }
  }

  async exportBranch(
    target: DisposeTarget & { repo: string; branch: string },
  ): Promise<{ branch: string; commit: string }> {
    await this.run("git", [
      "-C",
      target.repo,
      "fetch",
      "-q",
      target.path,
      `${target.branch}:refs/heads/${target.branch}`,
    ])
    const commit = (await this.run("git", ["-C", target.repo, "rev-parse", target.branch])).trim()
    return { branch: target.branch, commit }
  }

  private async load(dir: string): Promise<LayerfsState> {
    return JSON.parse(await fs.readFile(stateFile(dir), "utf8")) as LayerfsState
  }

  private save(dir: string, s: LayerfsState): Promise<void> {
    return fs.writeFile(stateFile(dir), `${JSON.stringify(s, null, 2)}\n`)
  }
}

function layerfsName(slug: string): string {
  const name = slug
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/g, "-")
    .replace(/^[^a-z0-9]+/, "")
    .slice(0, 40)
  return name || "task"
}

function unavailable(why: string): Error {
  return new Error(`LAYERFS_UNAVAILABLE: the layerfs workspace backend is unavailable: ${why}`)
}
