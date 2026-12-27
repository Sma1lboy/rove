import { execFile, spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { promises as fs, readFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { LocalExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { getPersistedString } from "@sma1lboy/rove-core/state/repos/repos.ts"
import type {
  CheckpointRecord,
  RewindResult,
  TakeCheckpointResult,
} from "@sma1lboy/rove-daemon/daemon/contracts/checkpoint-contracts.ts"
import { serialized, writeJsonAtomic } from "@sma1lboy/rove-daemon/daemon/infra/json-file.ts"
import { WORKSPACE_CAPABILITIES } from "@sma1lboy/rove-daemon/workspace.ts"
import { copyDependencyDirs } from "../worktree/clone-ignored.ts"
import { worktreePathFor } from "../worktree/paths.ts"
import type {
  DisposeTarget,
  MaterializeSpec,
  WorkspaceBackend,
  WorkspaceCheckpointer,
  WorkspaceHandle,
  WorkspaceRemount,
} from "./types.ts"

export const LAYERFS_CONFIG_KEY = "experimental.layerfs"
const DEFAULT_STORE = "rove"
const CALLER = "rove"
const DARWIN_MACOS_26 = 25
const STATUS_TIMEOUT_MS = 30_000
const READ_TIMEOUT_MS = 3_000

export type Run = (
  file: string,
  args: readonly string[],
  env?: NodeJS.ProcessEnv,
  signal?: AbortSignal,
) => Promise<string>

const execRun: Run = async (file, args, env, signal) => {
  try {
    const { stdout } = await promisify(execFile)(file, [...args], {
      maxBuffer: 64 * 1024 * 1024,
      ...(env ? { env } : {}),
      ...(signal ? { signal } : {}),
    })
    return stdout
  } catch (err) {
    const e = err as { stderr?: string; stdout?: string; message: string }
    throw new Error((e.stderr?.trim() || e.stdout?.trim() || e.message).slice(0, 2000))
  }
}

type Read = "ok" | "failed" | "no answer"

export function tryRead(
  dir: string,
  timeoutMs: number,
  [file, ...args]: readonly [string, ...string[]] = ["/bin/ls"],
): Promise<Read> {
  return new Promise((resolve) => {
    let late = false
    const child = spawn(file, [...args, dir], { stdio: "ignore" })
    const timer = setTimeout(() => {
      late = true
      child.kill("SIGKILL")
    }, timeoutMs)
    const end = (read: Read) => {
      clearTimeout(timer)
      resolve(late ? "no answer" : read)
    }
    child.on("error", () => end("failed"))
    child.on("exit", (code) => end(code === 0 ? "ok" : "failed"))
  })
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
  shown?: number
}

export interface LayerfsDeps {
  readonly run?: Run
  readonly configPath?: () => string | undefined
  readonly platform?: NodeJS.Platform
  readonly osRelease?: string
  readonly statusTimeoutMs?: number
  readonly tryRead?: (dir: string) => Promise<Read>
}

function stateFile(dir: string): string {
  return path.join(path.dirname(dir), `.${path.basename(dir)}.rove-layerfs.json`)
}

function shownCheckpoint(s: LayerfsState): CheckpointRecord | undefined {
  return s.checkpoints.find((c) => c.n === s.shown) ?? s.checkpoints.at(-1)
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
  private readonly osRelease: string
  private readonly statusTimeoutMs: number
  private readonly tryRead: (dir: string) => Promise<Read>

  constructor(deps: LayerfsDeps = {}) {
    this.run = deps.run ?? execRun
    this.configPath = deps.configPath ?? (() => getPersistedString(LAYERFS_CONFIG_KEY))
    this.platform = deps.platform ?? process.platform
    this.osRelease = deps.osRelease ?? os.release()
    this.statusTimeoutMs = deps.statusTimeoutMs ?? STATUS_TIMEOUT_MS
    this.tryRead = deps.tryRead ?? ((dir) => tryRead(dir, READ_TIMEOUT_MS))
  }

  async preflight(): Promise<void> {
    this.env()
  }

  private env(): Record<string, string> {
    if (this.platform !== "linux" && this.platform !== "darwin") {
      throw unavailable(`it runs on Linux and macOS, not ${this.platform}`)
    }
    if (this.platform === "darwin" && Number.parseInt(this.osRelease, 10) < DARWIN_MACOS_26) {
      throw unavailable("it needs macOS 26 or later; on macOS 15.1 opening a file in its mount never returns")
    }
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

  private exclusive<T>(dir: string, work: () => Promise<T>): Promise<T> {
    return serialized(`layerfs ${dir}`, work)
  }

  private store(): string {
    return this.env().LAYERFS_STORE || DEFAULT_STORE
  }

  private lfs(...args: string[]): Promise<Record<string, unknown>> {
    return this.call(args)
  }

  private async call(args: readonly string[], signal?: AbortSignal): Promise<Record<string, unknown>> {
    const { LAYERFS_BIN, LAYERFS_STORE: _store, ...rest } = this.env()
    const env = { ...process.env, ...rest }
    const out = await this.run(LAYERFS_BIN as string, [...args, "--caller", CALLER, "--json"], env, signal)
    return out.trim() ? (JSON.parse(out) as Record<string, unknown>) : {}
  }

  private ensureProject(repo: string): Promise<string> {
    const store = this.store()
    const project = `${store}/rove-${createHash("sha1").update(repo).digest("hex").slice(0, 12)}`
    return serialized(`layerfs project ${project}`, () => this.importOnce(repo, store, project))
  }

  private async ensureStore(store: string): Promise<void> {
    try {
      await this.lfs("store", "get", store)
    } catch (err) {
      if (refusal(err) !== "NotFound") throw err
      await this.lfs("store", "create", store)
    }
  }

  private async importOnce(repo: string, store: string, project: string): Promise<string> {
    try {
      await this.lfs("project", "get", project)
      return project
    } catch (err) {
      if (refusal(err) !== "NotFound") throw err
    }
    await serialized(`layerfs store ${store}`, () => this.ensureStore(store))
    const clone = await fs.mkdtemp(path.join(os.tmpdir(), "rove-layerfs-import-"))
    try {
      await this.run("git", ["clone", "-q", repo, clone])
      await copyDependencyDirs(new LocalExecHost(), repo, clone)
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
      await this.copyExclude(spec.repo, dir)
      await this.lfs("workspace", "commit", s.ws, "-m", "rove session start")
      await this.save(dir, s)
    } catch (err) {
      await this.teardown(s, dir, true).catch(() => {})
      throw err
    }
    return { backend: this.id, path: dir, ref: `${project}:${branch}` }
  }

  private async copyExclude(repo: string, dir: string): Promise<void> {
    const file = (await this.run("git", ["-C", repo, "rev-parse", "--git-path", "info/exclude"])).trim()
    const text = await fs.readFile(path.resolve(repo, file), "utf8").catch(ifMissing)
    if (text === undefined) return
    await fs.mkdir(path.join(dir, ".git/info"), { recursive: true })
    await fs.writeFile(path.join(dir, ".git/info/exclude"), text)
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
    if (this.platform !== "darwin") return
    const read = await this.tryRead(dir)
    if (read === "ok") return
    await this.unmount(s, dir, { discard: true, gone: true })
    throw noAccess(read)
  }

  private async unmount(
    s: LayerfsState,
    dir: string,
    opts: { readonly discard?: boolean; readonly gone?: boolean },
  ): Promise<void> {
    try {
      await this.lfs("workspace", "unmount", s.ws, ...(opts.discard ? ["--discard"] : []))
    } catch (err) {
      const code = refusal(err)
      if (code === "NotFound" && opts.gone) return
      if (code === "Busy") {
        throw new Error(`WORKSPACE_BUSY: a process still runs in ${dir}; close the task's terminals first`)
      }
      if (code === "Dirty") {
        throw new Error(`WORKSPACE_DIRTY: LayerFS has uncommitted changes in ${dir}; checkpoint first, or force`)
      }
      throw err
    }
  }

  private async teardown(s: LayerfsState | undefined, dir: string, discard: boolean): Promise<void> {
    if (s?.ws) await this.unmount(s, dir, { discard, gone: discard })
    await fs.rm(stateFile(dir), { force: true })
    await fs.rmdir(dir).catch(() => {})
  }

  async dispose(target: DisposeTarget, opts: Parameters<WorkspaceBackend["dispose"]>[1]): Promise<void> {
    const force = opts.force === true
    await this.exclusive(target.path, async () => {
      const s = await this.find(target.path).catch((err: unknown) => {
        if (force) return undefined
        throw err
      })
      await this.teardown(s, target.path, force)
    })
  }

  remount(dir: string): Promise<WorkspaceRemount | null> {
    return this.exclusive(dir, async () => {
      const s = await this.find(dir)
      if (!s || (await this.changes(s))) return null
      await this.unmount(s, dir, { gone: true })
      await this.mount(s, dir)
      await this.save(dir, s)
      const shown = shownCheckpoint(s)
      return shown ? { checkpoint: shown.n } : {}
    })
  }

  private async changes(s: LayerfsState): Promise<readonly { path: string }[] | null> {
    const abort = new AbortController()
    const late = Promise.withResolvers<never>()
    const timer = setTimeout(() => {
      abort.abort()
      late.reject(new Error(`LAYERFS_TIMEOUT: \`layerfs workspace status\` gave no answer for ${s.ws}`))
    }, this.statusTimeoutMs)
    try {
      const status = this.call(["workspace", "status", s.ws], abort.signal)
      const { changes } = (await Promise.race([status, late.promise])) as { changes?: { path: string }[] }
      return changes ?? []
    } catch (err) {
      if (refusal(err) === "NotFound") return null
      throw err
    } finally {
      clearTimeout(timer)
    }
  }

  async dirtyPaths(dir: string): Promise<readonly string[]> {
    const s = await this.find(dir)
    if (!s?.ws) return []
    const changes = await this.changes(s)
    if (!changes) await this.remount(dir)
    return (changes ?? []).map((c) => c.path.replace(/^\//, ""))
  }

  readonly checkpoints: WorkspaceCheckpointer = {
    take: (dir, opts) => this.exclusive(dir, () => this.take(dir, opts?.tabId)),
    list: async (dir) => (await this.load(dir)).checkpoints,
    rewind: async (dir, { to, who }) => {
      if (who !== undefined) throw new Error("REWIND_UNSUPPORTED: this workspace can only go back as a whole")
      return this.exclusive(dir, () => this.rewind(dir, to))
    },
  }

  private async rewind(dir: string, n: number): Promise<RewindResult> {
    const s = await this.load(dir)
    const target = s.checkpoints.find((c) => c.n === n)
    if (!target) throw new Error(`CHECKPOINT_NOT_FOUND: checkpoint ${n} does not exist`)
    const undo = (await this.take(dir)).checkpoint
    const after = await this.load(dir)
    const fork = `${after.branch.replace(/-r[0-9a-z]+$/, "")}-r${Date.now().toString(36)}`
    await this.lfs(
      "branch",
      "fork",
      after.project,
      fork,
      target.ref.slice(target.ref.lastIndexOf(":") + 1),
      "--at",
      target.commit,
    )
    await this.unmount(after, dir, { discard: true })
    after.branch = fork
    after.shown = n
    await this.mount(after, dir)
    await this.save(dir, after)
    return { target, undo, uncaptured: [] }
  }

  private async take(dir: string, tabId?: string): Promise<TakeCheckpointResult> {
    const s = await this.load(dir)
    const latest = s.checkpoints.at(-1)
    const reply = (await this.lfs("workspace", "commit", s.ws, "-m", "rove checkpoint")) as {
      commit: string
      unchanged?: boolean
    }
    const shown = shownCheckpoint(s)
    if (shown && reply.unchanged) return { created: false, checkpoint: shown }
    const checkpoint: CheckpointRecord = {
      n: (latest?.n ?? 0) + 1,
      ref: `layerfs:${s.project}:${s.branch}`,
      commit: reply.commit,
      tree: reply.commit,
      at: new Date().toISOString(),
      ...(tabId ? { tabId } : {}),
    }
    s.checkpoints.push(checkpoint)
    s.shown = checkpoint.n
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
    const text = await fs.readFile(stateFile(dir), "utf8")
    try {
      return JSON.parse(text) as LayerfsState
    } catch (err) {
      throw new Error(`LAYERFS_STATE_UNREADABLE: ${stateFile(dir)}: ${(err as Error).message}`)
    }
  }

  private find(dir: string): Promise<LayerfsState | undefined> {
    return this.load(dir).catch(ifMissing)
  }

  private save(dir: string, s: LayerfsState): Promise<void> {
    return writeJsonAtomic(stateFile(dir), s)
  }
}

function ifMissing(err: unknown): undefined {
  if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err
}

function layerfsName(slug: string): string {
  const name = slug
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/g, "-")
    .replace(/^[^a-z0-9]+/, "")
    .slice(0, 40)
  return name || "task"
}

function noAccess(read: Exclude<Read, "ok">): Error {
  const why =
    read === "no answer"
      ? "macOS is waiting for you to allow it"
      : "the read was refused or failed, most likely by macOS"
  return new Error(
    `LAYERFS_NO_ACCESS: Rove cannot read the session's folder: ${why}. A LayerFS folder counts as a network volume. Answer the prompt on that Mac's screen, or turn on Network Volumes for the app Rove runs in (${path.basename(process.execPath)} when it runs in the background) in System Settings, Privacy & Security, Files & Folders. Then try again`,
  )
}

function unavailable(why: string): Error {
  return new Error(`LAYERFS_UNAVAILABLE: the layerfs workspace backend is unavailable: ${why}`)
}
