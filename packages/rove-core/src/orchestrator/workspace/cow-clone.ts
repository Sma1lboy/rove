import { execFile } from "node:child_process"
import { promises as fs, statSync } from "node:fs"
import path from "node:path"
import { promisify } from "node:util"
import { LocalExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { isRemoteRepoKey } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { WORKSPACE_CAPABILITIES } from "@sma1lboy/rove-daemon/workspace.ts"
import { ForkUnsupportedError } from "../errors.ts"
import { CLONEFILEAT_PERL } from "../worktree/clone-ignored.ts"
import { worktreePathFor } from "../worktree/paths.ts"
import { forgetWorktree } from "../worktree/remove/forget.ts"
import type { GitWorktreeBackend } from "./git-worktree.ts"
import type { DisposeTarget, MaterializeSpec, WorkspaceBackend, WorkspaceHandle } from "./types.ts"

const run = promisify(execFile)

export type CloneProbe = (from: string, toDir: string) => Promise<boolean>

export type CloneEntries = (entries: readonly string[], to: string) => Promise<void>

export interface CowCloneDeps {
  readonly probe?: CloneProbe
  readonly cloneEntries?: CloneEntries
}

const CP_CHUNK = 200

function cloneFlags(): readonly string[] | null {
  if (process.platform === "darwin") return ["-c", "-R", "-P"]
  if (process.platform === "linux") return ["--reflink=always", "-a"]
  return null
}

const cpClone: CloneEntries = async (entries, to) => {
  const flags = cloneFlags()
  if (!flags) throw new ForkUnsupportedError(`copy-on-write clones are not supported on ${process.platform}`)
  for (let i = 0; i < entries.length; i += CP_CHUNK) {
    try {
      await run("cp", [...flags, ...entries.slice(i, i + CP_CHUNK), `${to}${path.sep}`])
    } catch (err) {
      const detail = (err as { stderr?: string }).stderr?.trim() || String(err)
      throw new Error(`cloning the worktree failed: ${detail}`)
    }
  }
}

const probeCache = new Map<string, Promise<boolean>>()

async function cloneOneFile(source: string, target: string): Promise<void> {
  if (process.platform === "darwin") await run("/usr/bin/perl", ["-e", CLONEFILEAT_PERL, source, target])
  else if (process.platform === "linux") await run("cp", ["--reflink=always", source, target])
  else throw new Error(`no clone primitive on ${process.platform}`)
}

const volumeProbe: CloneProbe = (from, toDir) => {
  const key = `${statSync(from).dev}:${statSync(toDir).dev}`
  let known = probeCache.get(key)
  if (!known) {
    known = (async () => {
      const probe = path.join(toDir, `.rove-clone-probe-${process.pid}`)
      try {
        await cloneOneFile(path.join(from, ".git"), probe)
        return true
      } catch {
        return false
      } finally {
        await fs.rm(probe, { force: true })
      }
    })()
    probeCache.set(key, known)
  }
  return known
}

async function git(cwd: string, args: readonly string[]): Promise<string> {
  const { stdout } = await run("git", [...args], { cwd, maxBuffer: 64 * 1024 * 1024 })
  return stdout.trim()
}

export class CowCloneBackend implements WorkspaceBackend {
  readonly id = "cow-clone"
  readonly capabilities = WORKSPACE_CAPABILITIES["cow-clone"]
  private readonly probe: CloneProbe
  private readonly cloneEntries: CloneEntries

  constructor(
    private readonly plain: GitWorktreeBackend,
    deps: CowCloneDeps = {},
  ) {
    this.probe = deps.probe ?? volumeProbe
    this.cloneEntries = deps.cloneEntries ?? cpClone
  }

  async materialize(spec: MaterializeSpec): Promise<WorkspaceHandle> {
    const parent = spec.forkFrom
    if (!parent) return { ...(await this.plain.materialize(spec)), backend: this.id }
    if (isRemoteRepoKey(spec.repo)) throw new ForkUnsupportedError("a remote project's worktree cannot be cloned")
    const target = worktreePathFor(spec.repo, spec.slug)
    const root = path.dirname(target)
    await fs.mkdir(root, { recursive: true })
    if (!(await this.probe(parent, root))) {
      throw new ForkUnsupportedError(
        `${parent} and ${root} are not on one volume that can clone files (APFS, btrfs, XFS with reflink); the fork would have to copy the whole tree`,
      )
    }
    const head = await git(parent, ["rev-parse", "HEAD"])
    await git(spec.repo, ["worktree", "add", "--no-checkout", "-b", spec.branch, target, head])
    try {
      const entries = (await fs.readdir(parent))
        .filter((name) => name !== ".git")
        .map((name) => path.join(parent, name))
      await this.cloneEntries(entries, target)
      await this.carryIndex(parent, target)
    } catch (err) {
      await this.discard(spec.repo, target, spec.branch)
      throw err
    }
    return { backend: this.id, path: target }
  }

  private async carryIndex(parent: string, target: string): Promise<void> {
    const indexOf = (dir: string) => git(dir, ["rev-parse", "--path-format=absolute", "--git-path", "index"])
    try {
      await fs.copyFile(await indexOf(parent), await indexOf(target))
      await git(target, ["update-index", "-q", "--refresh"])
    } catch {
      await git(target, ["reset", "-q"])
    }
  }

  private async discard(repo: string, target: string, branch: string): Promise<void> {
    await git(repo, ["worktree", "remove", "--force", target]).catch(() => {})
    await fs.rm(target, { recursive: true, force: true })
    const host = new LocalExecHost()
    await forgetWorktree((args, env) => host.run(["git", ...args], { cwd: repo, env }), host, target).catch(() => {})
    await git(repo, ["branch", "-D", branch]).catch(() => {})
  }

  dispose(target: DisposeTarget, opts: Parameters<WorkspaceBackend["dispose"]>[1]): Promise<void> {
    return this.plain.dispose(target, opts)
  }
}
