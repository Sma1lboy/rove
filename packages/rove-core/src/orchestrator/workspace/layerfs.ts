import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { promises as fs, readFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { getPersistedString } from "@sma1lboy/rove-core/state/repos.ts"
import type { CheckpointRecord, TakeCheckpointResult } from "@sma1lboy/rove-daemon/daemon/checkpoint-contracts"
import { LAUNCH_PREFIX_FILE } from "@sma1lboy/rove-daemon/daemon/pty-host-types"
import { WORKSPACE_CAPABILITIES } from "@sma1lboy/rove-daemon/workspace"
import { worktreePathFor } from "../worktree/paths.ts"
import type {
  DisposeTarget,
  MaterializeSpec,
  WorkspaceBackend,
  WorkspaceCheckpointer,
  WorkspaceHandle,
} from "./types.ts"

export const LAYERFS_CONFIG_KEY = "experimental.layerfs"
const STATE_FILE = ".rove-layerfs.json"
const SANDBOX_USER = "501:20"
const SANDBOX_HOME = "/tmp/rove-home"
const KILL_TAGGED = `for p in /proc/[0-9]*; do tr '\\0' '\\n' < $p/environ 2>/dev/null | grep -qx "$1" && kill -KILL \${p#/proc/}; done; true`
const KILL_UNDER = `for p in /proc/[0-9]*; do case $(readlink $p/cwd) in "$1"|"$1"/*) kill -KILL \${p#/proc/};; esac; done; sleep 0.2`

export type Run = (file: string, args: readonly string[]) => Promise<string>

const execRun: Run = async (file, args) => {
  try {
    const { stdout } = await promisify(execFile)(file, [...args], { maxBuffer: 64 * 1024 * 1024 })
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
  sandbox: string
  ws: string
  container: string
  branch: string
  gitBase: string
  checkpoints: CheckpointRecord[]
}

export interface LayerfsDeps {
  readonly run?: Run
  readonly configPath?: () => string | undefined
  readonly platform?: NodeJS.Platform
}

export class LayerfsBackend implements WorkspaceBackend {
  readonly id = "layerfs"
  readonly capabilities = WORKSPACE_CAPABILITIES.layerfs
  private readonly run: Run
  private readonly configPath: () => string | undefined
  private readonly platform: NodeJS.Platform
  private rootChecked = false

  constructor(deps: LayerfsDeps = {}) {
    this.run = deps.run ?? execRun
    this.configPath = deps.configPath ?? (() => getPersistedString(LAYERFS_CONFIG_KEY))
    this.platform = deps.platform ?? process.platform
  }

  async preflight(): Promise<void> {
    this.env()
    await this.requireRoot()
  }

  private env(): Record<string, string> {
    if (this.platform !== "linux") throw unavailable(`it runs on Linux Runners only, not ${this.platform}`)
    const file = this.configPath()
    if (!file) throw unavailable(`set ${LAYERFS_CONFIG_KEY} in state.json to a LayerFS env file`)
    let env: Record<string, string>
    try {
      env = parseLayerfsEnv(readFileSync(file, "utf8"))
    } catch (err) {
      throw unavailable(`cannot read ${file}: ${(err as Error).message}`)
    }
    for (const key of ["LAYERFS_CLI", "LAYERFS_NODE", "LAYERFS_HOME", "LAYERFS_STORE_PATH", "LAYERFS_IMAGE"]) {
      if (!env[key]) throw unavailable(`${file} does not set ${key}`)
    }
    return env
  }

  private async requireRoot(): Promise<void> {
    if (this.rootChecked) return
    try {
      await this.run("sudo", ["-n", "true"])
    } catch {
      throw new Error(
        "LAYERFS_NEEDS_ROOT: LayerFS Store calls run as root, and `sudo -n` cannot (configure passwordless sudo for this user)",
      )
    }
    this.rootChecked = true
  }

  private async lfs(project: string, ...args: string[]): Promise<Record<string, unknown>> {
    const env = this.env()
    await this.requireRoot()
    const pass = Object.entries(env)
      .filter(([k]) => k !== "LAYERFS_CLI" && k !== "LAYERFS_NODE")
      .map(([k, v]) => `${k}=${v}`)
    const out = await this.run("sudo", [
      "-n",
      "env",
      ...pass,
      `LAYERFS_PROJECT=${project}`,
      env.LAYERFS_NODE as string,
      env.LAYERFS_CLI as string,
      ...args,
    ])
    return JSON.parse(out) as Record<string, unknown>
  }

  private docker(...args: string[]): Promise<string> {
    return this.run("docker", args)
  }

  private inSandbox(s: Pick<LayerfsState, "container">, dir: string, ...argv: string[]): Promise<string> {
    return this.docker("exec", "-u", SANDBOX_USER, "-w", dir, "-e", `HOME=${SANDBOX_HOME}`, s.container, ...argv)
  }

  private async ensureProject(repo: string): Promise<string> {
    const project = `rove-${createHash("sha1").update(repo).digest("hex").slice(0, 12)}`
    try {
      await this.lfs(project, "project", "list_branches", "--page-size", "1")
    } catch {
      await this.lfs(project, "init", project, repo, "--timeout", "1800000")
    }
    return project
  }

  async materialize(spec: MaterializeSpec): Promise<WorkspaceHandle> {
    if (spec.forkFrom || spec.path) throw unavailable("a layerfs task cannot be forked or borrow a directory")
    this.env()
    const dir = worktreePathFor(spec.repo, spec.slug)
    const project = await this.ensureProject(spec.repo)
    const branch = `${spec.slug}-${Date.now().toString(36)}`
    await this.lfs(project, "branch", "fork", branch)
    const { sandbox } = (await this.lfs(project, "sandbox", "create")) as { sandbox: string }
    const s: LayerfsState = { project, sandbox, ws: "", container: "", branch, gitBase: "", checkpoints: [] }
    try {
      s.container = await this.containerOf(project, sandbox)
      await this.mount(s, dir)
      s.gitBase = await this.carryBase(s, dir, spec.repo, spec.baseRef ?? "HEAD")
      await this.inSandbox(s, dir, "git", "checkout", "-q", "-b", spec.branch, s.gitBase)
      const reap = [
        "docker",
        "exec",
        "-u",
        SANDBOX_USER,
        s.container,
        "sh",
        "-c",
        KILL_TAGGED,
        "sh",
        "ROVE_LAUNCH={launch}",
      ]
      await fs.writeFile(
        path.join(dir, LAUNCH_PREFIX_FILE),
        JSON.stringify({ prefix: this.launchPrefix(s, dir), reap }),
      )
      await this.save(dir, s)
    } catch (err) {
      await this.teardown(s, dir, true).catch(() => {})
      throw err
    }
    return { backend: this.id, path: dir, ref: `${project}:${branch}` }
  }

  private async carryBase(s: LayerfsState, dir: string, repo: string, ref: string): Promise<string> {
    const commit = (await this.run("git", ["-C", repo, "rev-parse", "--verify", `${ref}^{commit}`])).trim()
    try {
      await this.inSandbox(s, dir, "git", "cat-file", "-e", `${commit}^{commit}`)
      return commit
    } catch {}
    const have = (await this.inSandbox(s, dir, "git", "rev-parse", "HEAD")).trim()
    const inner = `/tmp/rove-import-${process.pid}.bundle`
    const local = path.join(os.tmpdir(), `rove-layerfs-${process.pid}-${Date.now()}.bundle`)
    const named = (await this.run("git", ["-C", repo, "rev-parse", "--symbolic-full-name", ref])).trim()
    try {
      await this.run("git", ["-C", repo, "bundle", "create", "-q", local, named || "--all", `^${have}`])
      await this.docker("cp", local, `${s.container}:${inner}`)
      await this.inSandbox(s, dir, "git", "bundle", "unbundle", inner)
    } finally {
      await fs.rm(local, { force: true })
    }
    return commit
  }

  private launchPrefix(s: LayerfsState, dir: string): string[] {
    const env = [
      "-e",
      `HOME=${SANDBOX_HOME}`,
      "-e",
      "ROVE_LAUNCH={launch}",
      "-e",
      "TERM",
      "-e",
      "COLUMNS",
      "-e",
      "LINES",
    ]
    return ["docker", "exec", "-it", "-u", SANDBOX_USER, "-w", dir, ...env, s.container]
  }

  private async containerOf(project: string, sandbox: string): Promise<string> {
    const id = (
      await this.docker(
        "ps",
        "-q",
        "--filter",
        `label=layerfs.project=${project}`,
        "--filter",
        `label=layerfs.sandbox=${sandbox}`,
      )
    ).trim()
    if (!id || id.includes("\n")) throw new Error(`no single container for LayerFS sandbox ${project}/${sandbox}`)
    return id
  }

  private async mount(s: LayerfsState, dir: string): Promise<void> {
    s.ws = ((await this.lfs(s.project, "workspace", "mount", s.sandbox, s.branch)) as { ws: string }).ws
    await fs.mkdir(dir, { recursive: true })
    await this.bind(s, dir)
  }

  private async bind(s: LayerfsState, dir: string): Promise<void> {
    const mountPath = s.ws.slice(s.ws.indexOf(":") + 1)
    const script = `mkdir -p "$1" ${SANDBOX_HOME} && chown ${SANDBOX_USER} ${SANDBOX_HOME} && mount --bind "$2" "$1"`
    await this.docker("exec", "-u", "0", s.container, "sh", "-c", script, "sh", dir, mountPath)
  }

  private async unbind(s: LayerfsState, dir: string): Promise<void> {
    try {
      await this.docker("exec", "-u", "0", s.container, "umount", dir)
    } catch (err) {
      if (!/busy/i.test((err as Error).message)) throw err
      throw new Error(
        `WORKSPACE_BUSY: a process still runs in ${dir} inside the sandbox; close the task's terminals first`,
      )
    }
  }

  private async unmount(s: LayerfsState, dir: string, discard: boolean): Promise<void> {
    await this.unbind(s, dir)
    try {
      await this.lfs(s.project, "workspace", "unmount", s.ws, ...(discard ? ["--discard"] : []))
    } catch (err) {
      await this.bind(s, dir)
      if (!/"code":"Dirty"/.test((err as Error).message)) throw err
      throw new Error(`WORKSPACE_DIRTY: LayerFS has uncommitted changes in ${dir}; checkpoint first, or force`)
    }
  }

  private async teardown(s: LayerfsState, dir: string, discard: boolean): Promise<void> {
    if (s.ws) {
      if (s.container) await this.docker("exec", "-u", SANDBOX_USER, s.container, "sh", "-c", KILL_UNDER, "sh", dir)
      await this.unmount(s, dir, discard)
    }
    await this.lfs(s.project, "sandbox", "close", s.sandbox)
    await fs.rm(path.join(dir, STATE_FILE), { force: true })
    await fs.rm(path.join(dir, LAUNCH_PREFIX_FILE), { force: true })
    await fs.rmdir(dir).catch(() => {})
  }

  async dispose(target: DisposeTarget, opts: Parameters<WorkspaceBackend["dispose"]>[1]): Promise<void> {
    const s = await this.load(target.path).catch(() => undefined)
    if (!s) {
      await fs.rm(path.join(target.path, LAUNCH_PREFIX_FILE), { force: true })
      await fs.rmdir(target.path).catch(() => {})
      return
    }
    await this.teardown(s, target.path, opts.force === true)
  }

  async dirtyPaths(dir: string): Promise<readonly string[]> {
    const s = await this.load(dir).catch(() => undefined)
    if (!s?.ws) return []
    const { items } = (await this.lfs(s.project, "sandbox", "list_workspaces", s.sandbox)) as {
      items: { path: string; changed: boolean }[]
    }
    const mine = items.find((w) => `${s.sandbox}:${w.path}` === s.ws)
    return mine?.changed ? ["(changes since the last checkpoint, inside the LayerFS sandbox)"] : []
  }

  readonly checkpoints: WorkspaceCheckpointer = {
    take: (dir, opts) => this.take(dir, opts?.tabId),
    list: async (dir) => (await this.load(dir)).checkpoints,
    rewind: async (dir, n) => {
      const s = await this.load(dir)
      const target = s.checkpoints.find((c) => c.n === n)
      if (!target) throw new Error(`CHECKPOINT_NOT_FOUND: checkpoint ${n} does not exist`)
      const undo = (await this.take(dir)).checkpoint
      const after = await this.load(dir)
      const fork = `${after.branch.replace(/-r[0-9a-z]+$/, "")}-r${Date.now().toString(36)}`
      await this.lfs(after.project, "branch", "fork", fork, target.commit)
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
    const reply = (await this.lfs(
      s.project,
      "workspace",
      "commit",
      s.ws,
      "-m",
      "rove checkpoint",
      ...(latest ? [] : ["--force"]),
    )) as {
      kind: string
      head: string
      root?: string
      commit?: { root: string }
    }
    if (latest && reply.kind === "UpToDate") return { created: false, checkpoint: latest }
    const checkpoint: CheckpointRecord = {
      n: (latest?.n ?? 0) + 1,
      ref: `layerfs:${s.project}:${s.branch}`,
      commit: reply.head,
      tree: reply.commit?.root ?? reply.root ?? reply.head,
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
    const s = await this.load(target.path)
    const inner = `/tmp/rove-export-${process.pid}.bundle`
    await this.inSandbox(s, target.path, "git", "bundle", "create", "-q", inner, target.branch, `^${s.gitBase}`)
    const local = path.join(os.tmpdir(), `rove-layerfs-${process.pid}-${Date.now()}.bundle`)
    try {
      await this.docker("cp", `${s.container}:${inner}`, local)
      await this.run("git", ["-C", target.repo, "fetch", "-q", local, `${target.branch}:refs/heads/${target.branch}`])
      const commit = (await this.run("git", ["-C", target.repo, "rev-parse", target.branch])).trim()
      return { branch: target.branch, commit }
    } finally {
      await fs.rm(local, { force: true })
    }
  }

  private async load(dir: string): Promise<LayerfsState> {
    return JSON.parse(await fs.readFile(path.join(dir, STATE_FILE), "utf8")) as LayerfsState
  }

  private save(dir: string, s: LayerfsState): Promise<void> {
    return fs.writeFile(path.join(dir, STATE_FILE), `${JSON.stringify(s, null, 2)}\n`)
  }
}

function unavailable(why: string): Error {
  return new Error(`LAYERFS_UNAVAILABLE: the layerfs workspace backend is unavailable: ${why}`)
}
