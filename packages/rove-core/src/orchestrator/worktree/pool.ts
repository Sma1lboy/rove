import { randomBytes } from "node:crypto"
import fs from "node:fs/promises"
import path from "node:path"
import { roveStateDir } from "@sma1lboy/rove-core/env.ts"
import { type ExecHost, LocalExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { READ_ONLY_GIT_ENV } from "@sma1lboy/rove-core/lib/node/process/git-env.ts"
import { loadStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { type CloneIgnoredDeps, cloneIgnoredDirs, defaultCloneDeps } from "./clone-ignored.ts"
import { canonicalize, worktreeRootFor } from "./paths.ts"
import { forgetWorktree } from "./remove/forget.ts"
import { resolveWorktreeStart } from "./resolve-start.ts"

export const WORKTREE_POOL_SIZE_KEY = "worktree.poolSize"
export const DEFAULT_POOL_SIZE = 2
const MAX_POOL_SIZE = 8
export const POOL_TTL_MS = 24 * 60 * 60 * 1000
const PENDING_TTL_MS = 60 * 60 * 1000
export const POOL_DIR_NAME = ".rove-pool"

export interface PoolEntry {
  readonly id: string
  readonly repo: string
  readonly path: string
  readonly baseRef: string
  readonly createdAt: number
  readonly ready: boolean
}

export function normalizePoolSize(value: unknown): number {
  const n =
    typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : Number.NaN
  return Number.isInteger(n) && n >= 0 ? Math.min(n, MAX_POOL_SIZE) : DEFAULT_POOL_SIZE
}

export const WORKTREE_POOL_SIZE_ENV = "ROVE_WORKTREE_POOL_SIZE"

export function poolSize(): number {
  const env = process.env[WORKTREE_POOL_SIZE_ENV]
  return normalizePoolSize(env !== undefined && env !== "" ? env : loadStateFile()[WORKTREE_POOL_SIZE_KEY])
}

function metaDir(): string {
  return path.join(roveStateDir(), "worktree-pool")
}

function metaPath(id: string): string {
  return path.join(metaDir(), `${id}.json`)
}

function parseEntry(text: string): PoolEntry | null {
  try {
    const raw = JSON.parse(text) as Partial<PoolEntry>
    if (
      typeof raw.id !== "string" ||
      typeof raw.repo !== "string" ||
      typeof raw.path !== "string" ||
      typeof raw.baseRef !== "string" ||
      typeof raw.createdAt !== "number" ||
      typeof raw.ready !== "boolean" ||
      !path.isAbsolute(raw.repo) ||
      !isPoolPath(raw.path)
    ) {
      return null
    }
    return raw as PoolEntry
  } catch {
    return null
  }
}

export async function listPoolEntries(): Promise<PoolEntry[]> {
  let names: string[]
  try {
    names = await fs.readdir(metaDir())
  } catch {
    return []
  }
  const entries: PoolEntry[] = []
  for (const name of names) {
    if (!name.endsWith(".json")) continue
    const text = await fs.readFile(path.join(metaDir(), name), "utf8").catch(() => null)
    const entry = text === null ? null : parseEntry(text)
    if (entry && `${entry.id}.json` === name) entries.push(entry)
  }
  return entries.sort((a, b) => a.createdAt - b.createdAt)
}

async function writeEntry(entry: PoolEntry): Promise<void> {
  await fs.mkdir(metaDir(), { recursive: true })
  const tmp = `${metaPath(entry.id)}.${process.pid}.tmp`
  await fs.writeFile(tmp, JSON.stringify(entry))
  await fs.rename(tmp, metaPath(entry.id))
}

async function takeEntry(entry: PoolEntry): Promise<boolean> {
  try {
    await fs.unlink(metaPath(entry.id))
    return true
  } catch {
    return false
  }
}

function isPoolPath(p: string): boolean {
  return path.isAbsolute(p) && path.basename(path.dirname(p)) === POOL_DIR_NAME
}

function sameRepo(a: string, b: string): boolean {
  return canonicalize(a) === canonicalize(b)
}

async function git(exec: ExecHost, cwd: string, args: readonly string[], readOnly = false) {
  return exec.run(["git", ...args], { cwd, ...(readOnly ? { env: READ_ONLY_GIT_ENV } : {}) })
}

async function gitOut(exec: ExecHost, cwd: string, args: readonly string[]): Promise<string | null> {
  const r = await git(exec, cwd, args, true)
  return r.exitCode === 0 ? r.stdout.trim() : null
}

async function removeCheckout(exec: ExecHost, repo: string, worktreePath: string): Promise<void> {
  await git(exec, repo, ["worktree", "remove", "--force", worktreePath]).catch(() => null)
  if (isPoolPath(worktreePath) && (await exec.exists(worktreePath)))
    await fs.rm(worktreePath, { recursive: true, force: true })
  await forgetWorktree((args, env) => exec.run(["git", ...args], { cwd: repo, env }), exec, worktreePath).catch(
    () => null,
  )
}

async function discard(exec: ExecHost, entry: PoolEntry): Promise<void> {
  if (await exec.exists(entry.repo)) await removeCheckout(exec, entry.repo, entry.path)
  else await fs.rm(entry.path, { recursive: true, force: true })
}

async function isClaimable(exec: ExecHost, entry: PoolEntry, repo: string): Promise<boolean> {
  if (!(await exec.exists(entry.path))) return false
  const [head, status, common, repoCommon] = await Promise.all([
    gitOut(exec, entry.path, ["rev-parse", "--abbrev-ref", "HEAD"]),
    gitOut(exec, entry.path, ["status", "--porcelain", "--untracked-files=normal"]),
    gitOut(exec, entry.path, ["rev-parse", "--path-format=absolute", "--git-common-dir"]),
    gitOut(exec, repo, ["rev-parse", "--path-format=absolute", "--git-common-dir"]),
  ])
  return head === "HEAD" && status === "" && common !== null && repoCommon !== null && sameRepo(common, repoCommon)
}

async function isDefaultBase(exec: ExecHost, repo: string, baseRef: string | undefined): Promise<boolean> {
  if (!baseRef) return true
  const [originHead, current] = await Promise.all([
    gitOut(exec, repo, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]),
    gitOut(exec, repo, ["symbolic-ref", "--short", "HEAD"]),
  ])
  const names = new Set<string>()
  if (originHead) names.add(originHead).add(originHead.replace(/^origin\//, ""))
  if (current) names.add(current).add(`origin/${current}`)
  return names.has(baseRef)
}

export interface ClaimArgs {
  readonly repo: string
  readonly target: string
  readonly branch: string
  readonly baseRef?: string
}

export class WorktreePool {
  private readonly exec: ExecHost = new LocalExecHost()
  private readonly refilling = new Map<string, Promise<void>>()

  constructor(
    private readonly cloneDeps: CloneIgnoredDeps = defaultCloneDeps(new LocalExecHost()),
    private readonly now: () => number = Date.now,
  ) {}

  async claim(args: ClaimArgs): Promise<boolean> {
    if (poolSize() === 0) return false
    const { exec } = this
    if (await exec.exists(args.target)) return false
    if (
      (await git(exec, args.repo, ["rev-parse", "--verify", "--quiet", `refs/heads/${args.branch}`], true)).exitCode ===
      0
    ) {
      return false
    }
    if (!(await isDefaultBase(exec, args.repo, args.baseRef))) return false
    const cutoff = this.now() - POOL_TTL_MS
    const candidates = (await listPoolEntries()).filter(
      (e) => e.ready && e.createdAt > cutoff && sameRepo(e.repo, args.repo),
    )
    for (const entry of candidates) {
      if (!(await takeEntry(entry))) continue
      if (!(await isClaimable(exec, entry, args.repo))) {
        await discard(exec, entry)
        continue
      }
      return await this.moveInto(entry, args)
    }
    return false
  }

  private async moveInto(entry: PoolEntry, args: ClaimArgs): Promise<boolean> {
    const { exec } = this
    await exec.mkdirp(path.dirname(args.target))
    const moved = await git(exec, args.repo, ["worktree", "move", entry.path, args.target])
    if (moved.exitCode !== 0) {
      await discard(exec, entry)
      return false
    }
    const start = args.baseRef
      ? await resolveWorktreeStart(exec, args.repo, args.baseRef)
      : await gitOut(exec, args.repo, ["rev-parse", "HEAD"])
    const checkout = start
      ? await git(exec, args.target, ["checkout", "-q", "-B", args.branch, start])
      : { exitCode: 1 }
    if (checkout.exitCode !== 0) {
      await removeCheckout(exec, args.repo, args.target)
      return false
    }
    await cloneIgnoredDirs(exec, args.repo, args.target, this.cloneDeps)
    return true
  }

  refill(repo: string): void {
    if (this.refilling.has(repo) || poolSize() === 0) return
    const work = this.fill(repo)
      .catch((err) =>
        this.cloneDeps.log(`warming worktrees for ${repo} failed: ${err instanceof Error ? err.message : err}`),
      )
      .finally(() => this.refilling.delete(repo))
    this.refilling.set(repo, work)
  }

  async idle(): Promise<void> {
    while (this.refilling.size > 0) await Promise.all(this.refilling.values())
  }

  private async fill(repo: string): Promise<void> {
    const size = poolSize()
    const have = (await listPoolEntries()).filter((e) => sameRepo(e.repo, repo)).length
    for (let n = have; n < size; n++) await this.warmOne(repo)
  }

  private async warmOne(repo: string): Promise<void> {
    const { exec } = this
    const head = await gitOut(exec, repo, ["rev-parse", "--verify", "HEAD^{commit}"])
    if (!head) return
    const id = `${this.now().toString(36)}-${randomBytes(4).toString("hex")}`
    const entry: PoolEntry = {
      id,
      repo,
      path: path.join(worktreeRootFor(repo), POOL_DIR_NAME, id),
      baseRef: head,
      createdAt: this.now(),
      ready: false,
    }
    await writeEntry(entry)
    await exec.mkdirp(path.dirname(entry.path))
    const added = await git(exec, repo, ["worktree", "add", "-q", "--detach", entry.path, head])
    if (added.exitCode !== 0) {
      if (await takeEntry(entry)) await discard(exec, entry)
      throw new Error(added.stderr.trim() || `git worktree add exited ${added.exitCode}`)
    }
    await cloneIgnoredDirs(exec, repo, entry.path, this.cloneDeps)
    await writeEntry({ ...entry, ready: true })
  }
}

export interface PoolRemoval {
  readonly repo: string
  readonly path: string
  readonly createdAt: number
}

async function removeWhere(keep: (entry: PoolEntry, all: readonly PoolEntry[]) => boolean): Promise<PoolRemoval[]> {
  const exec = new LocalExecHost()
  const all = await listPoolEntries()
  const removed: PoolRemoval[] = []
  for (const entry of all) {
    if (keep(entry, all) || !(await takeEntry(entry))) continue
    await discard(exec, entry)
    removed.push({ repo: entry.repo, path: entry.path, createdAt: entry.createdAt })
  }
  return removed
}

export async function sweepWorktreePool(now: number = Date.now()): Promise<PoolRemoval[]> {
  const size = poolSize()
  const repoGone = new Map<string, boolean>()
  for (const e of await listPoolEntries()) {
    if (!repoGone.has(e.repo)) repoGone.set(e.repo, !(await new LocalExecHost().exists(e.repo)))
  }
  return removeWhere((entry, all) => {
    if (repoGone.get(entry.repo)) return false
    if (now - entry.createdAt > (entry.ready ? POOL_TTL_MS : PENDING_TTL_MS)) return false
    if (!entry.ready) return true
    const newer = all.filter((e) => e.ready && sameRepo(e.repo, entry.repo) && e.createdAt > entry.createdAt)
    return newer.length < size
  })
}

export async function drainWorktreePool(): Promise<PoolRemoval[]> {
  return removeWhere(() => false)
}

export function startWorktreePoolSweep(log: (line: string) => void = () => {}, tickMs = PENDING_TTL_MS): () => void {
  const run = (): void => {
    sweepWorktreePool()
      .then((removed) => {
        if (removed.length > 0) log(`removed ${removed.length} idle pre-warmed worktree(s)`)
      })
      .catch((err) => log(`worktree pool sweep failed: ${err instanceof Error ? err.message : err}`))
  }
  run()
  const timer = setInterval(run, tickMs)
  timer.unref?.()
  return () => clearInterval(timer)
}
