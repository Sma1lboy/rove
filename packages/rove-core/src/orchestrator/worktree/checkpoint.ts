import path from "node:path"
import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import type {
  CheckpointRecord,
  RewindResult,
  TakeCheckpointResult,
} from "@sma1lboy/rove-daemon/daemon/checkpoint-contracts"
import type { GitRunOpts, GitRunResult } from "./git.ts"
import { canonicalize } from "./paths.ts"

export interface CheckpointDeps {
  runGit(exec: ExecHost, args: readonly string[], opts: GitRunOpts): Promise<GitRunResult>
}

export const CHECKPOINT_RETENTION = 100

const REF_ROOT = "refs/rove/checkpoints"
const TEMP_INDEX_PREFIX = "rove-ckpt-index-"
const STALE_TEMP_INDEX_MINUTES = 60
const BUSY_MARKERS: Readonly<Record<string, string>> = {
  "rebase-merge": "a rebase",
  "rebase-apply": "a rebase or `git am`",
  MERGE_HEAD: "a merge",
  CHERRY_PICK_HEAD: "a cherry-pick",
  REVERT_HEAD: "a revert",
  BISECT_LOG: "a bisect",
}

export class CheckpointError extends Error {
  constructor(
    readonly code: "CHECKPOINT_NOT_FOUND" | "CHECKPOINT_FAILED" | "CHECKPOINT_REFUSED",
    reason: string,
  ) {
    super(`${code}: ${reason}`)
    this.name = "CheckpointError"
  }
}

export function checkpointRef(taskId: string, n: number): string {
  return `${REF_ROOT}/${taskId}/${n}`
}

const FALLBACK_IDENTITY = {
  GIT_AUTHOR_NAME: "Rove",
  GIT_AUTHOR_EMAIL: "rove@localhost",
  GIT_COMMITTER_NAME: "Rove",
  GIT_COMMITTER_EMAIL: "rove@localhost",
}

function parseSubject(subject: string): { at: string; tabId?: string } {
  const parts = subject.trim().split(/\s+/).slice(3)
  const at = parts.pop() ?? ""
  return parts[0] ? { at, tabId: parts[0] } : { at }
}

export async function listCheckpoints(
  deps: CheckpointDeps,
  exec: ExecHost,
  cwd: string,
  taskId: string,
): Promise<CheckpointRecord[]> {
  const prefix = `${REF_ROOT}/${taskId}/`
  const out = await deps.runGit(
    exec,
    ["for-each-ref", "--format=%(refname)%09%(objectname)%09%(tree)%09%(subject)", prefix],
    {
      cwd,
      allowFail: true,
      readOnly: true,
    },
  )
  if (out.exitCode !== 0) return []
  const records: CheckpointRecord[] = []
  for (const line of out.stdout.split("\n")) {
    const [ref, commit, tree, subject = ""] = line.split("\t")
    const n = Number(ref?.slice(prefix.length))
    if (!ref || !commit || !tree || !Number.isInteger(n)) continue
    records.push({ n, ref, commit, tree, ...parseSubject(subject) })
  }
  return records.sort((a, b) => a.n - b.n)
}

async function gitlinkPaths(exec: ExecHost, deps: CheckpointDeps, cwd: string, tree: string): Promise<string[]> {
  const out = await deps.runGit(exec, ["ls-tree", "-r", tree], { cwd, allowFail: true, readOnly: true })
  if (out.exitCode !== 0) return []
  return out.stdout
    .split("\n")
    .filter((line) => line.startsWith("160000 "))
    .map((line) => line.slice(line.indexOf("\t") + 1))
    .filter((p) => p.length > 0)
}

async function isSameDir(exec: ExecHost, dir: string, toplevel: string): Promise<boolean> {
  if (!exec.isRemote) return canonicalize(dir) === canonicalize(toplevel)
  const norm = (p: string) => path.posix.resolve("/", p)
  if (norm(dir) === norm(toplevel)) return true
  // git reports the physical path, so a symlinked remote base needs the remote's own resolution
  const physical = await exec.run(["pwd", "-P"], { cwd: dir })
  return physical.exitCode === 0 && norm(physical.stdout.trim()) === norm(toplevel)
}

/** Throws unless `add -A` / `read-tree -u` are safe here; returns the work tree's git dir. */
async function assertSafeWorkTree(deps: CheckpointDeps, exec: ExecHost, cwd: string): Promise<string> {
  const out = await deps.runGit(exec, ["rev-parse", "--show-toplevel", "--git-dir"], {
    cwd,
    allowFail: true,
    readOnly: true,
  })
  const [toplevel, rawGitDir] = out.stdout.split("\n")
  if (out.exitCode !== 0 || !toplevel || !rawGitDir)
    throw new CheckpointError("CHECKPOINT_FAILED", `${cwd} is not a git work tree`)
  if (!(await isSameDir(exec, cwd, toplevel)))
    throw new CheckpointError("CHECKPOINT_REFUSED", `${cwd} is not the root of its git work tree (${toplevel})`)
  const gitDir = path.resolve(cwd, rawGitDir)
  const busy = (await exec.readdir(gitDir)).find((name) => Object.hasOwn(BUSY_MARKERS, name))
  if (busy)
    throw new CheckpointError(
      "CHECKPOINT_REFUSED",
      `${BUSY_MARKERS[busy]} is in progress in ${cwd} (${busy}); finish or abort it first`,
    )
  const unmerged = await deps.runGit(exec, ["ls-files", "--unmerged"], { cwd, allowFail: true, readOnly: true })
  if (unmerged.exitCode !== 0) throw new CheckpointError("CHECKPOINT_FAILED", "git ls-files --unmerged failed")
  if (unmerged.stdout.trim())
    throw new CheckpointError("CHECKPOINT_REFUSED", `${cwd} has unresolved merge conflicts in its index`)
  return gitDir
}

export async function removeStaleTempIndexes(
  exec: ExecHost,
  gitDir: string,
  olderThanMinutes: number = STALE_TEMP_INDEX_MINUTES,
): Promise<void> {
  // ctime, not mtime: `cp -p` gives a brand-new temp index the real index's old mtime
  const match = ["-name", `${TEMP_INDEX_PREFIX}*`, "!", "-name", `${TEMP_INDEX_PREFIX}${process.pid}-*`]
  await exec
    .run([
      "find",
      `${gitDir}/`,
      "-maxdepth",
      "1",
      "-type",
      "f",
      ...match,
      "-cmin",
      `+${olderThanMinutes}`,
      "-exec",
      "rm",
      "-f",
      "{}",
      "+",
    ])
    .catch(() => undefined)
}

async function withTempIndex<T>(
  deps: CheckpointDeps,
  exec: ExecHost,
  cwd: string,
  body: (
    gitIdx: (args: readonly string[], extraEnv?: Record<string, string>) => Promise<GitRunResult>,
    indexPath: string,
  ) => Promise<T>,
): Promise<T> {
  const name = `${TEMP_INDEX_PREFIX}${process.pid}-${Math.random().toString(36).slice(2, 8)}`
  const indexPath = (
    await deps.runGit(exec, ["rev-parse", "--git-path", name], { cwd, allowFail: true, readOnly: true })
  ).stdout.trim()
  if (!indexPath) throw new CheckpointError("CHECKPOINT_FAILED", `${cwd} is not a git work tree`)
  try {
    return await body(
      (args, extraEnv) =>
        deps.runGit(exec, args, { cwd, allowFail: true, env: { GIT_INDEX_FILE: indexPath, ...extraEnv } }),
      indexPath,
    )
  } finally {
    await exec.run(["rm", "-f", indexPath], { cwd }).catch(() => undefined)
  }
}

async function snapshotTree(
  deps: CheckpointDeps,
  exec: ExecHost,
  cwd: string,
  head: string,
): Promise<{ tree: string; uncaptured: string[] }> {
  const tree = await withTempIndex(deps, exec, cwd, async (gitIdx, indexPath) => {
    const real = (
      await deps.runGit(exec, ["rev-parse", "--git-path", "index"], { cwd, allowFail: true, readOnly: true })
    ).stdout.trim()
    const copied =
      real !== "" && (await exec.run(["cp", "-p", real, indexPath], { cwd }).catch(() => undefined))?.exitCode === 0
    if (!copied && head && (await gitIdx(["read-tree", head])).exitCode !== 0)
      throw new CheckpointError("CHECKPOINT_FAILED", "read-tree failed")
    if ((await gitIdx(["add", "-A"])).exitCode !== 0)
      throw new CheckpointError("CHECKPOINT_FAILED", "git add -A failed")
    const written = (await gitIdx(["write-tree"])).stdout.trim()
    if (!written) throw new CheckpointError("CHECKPOINT_FAILED", "write-tree failed")
    return written
  })
  return { tree, uncaptured: await gitlinkPaths(exec, deps, cwd, tree) }
}

async function headCommit(deps: CheckpointDeps, exec: ExecHost, cwd: string): Promise<string> {
  const out = await deps.runGit(exec, ["rev-parse", "--verify", "-q", "HEAD"], { cwd, allowFail: true, readOnly: true })
  return out.exitCode === 0 ? out.stdout.trim() : ""
}

export async function takeCheckpoint(
  deps: CheckpointDeps,
  exec: ExecHost,
  worktreePath: string,
  taskId: string,
  opts: { readonly tabId?: string; readonly now?: Date } = {},
): Promise<TakeCheckpointResult> {
  await removeStaleTempIndexes(exec, await assertSafeWorkTree(deps, exec, worktreePath))
  const head = await headCommit(deps, exec, worktreePath)
  const { tree, uncaptured } = await snapshotTree(deps, exec, worktreePath, head)

  const existing = await listCheckpoints(deps, exec, worktreePath, taskId)
  const latest = existing[existing.length - 1]
  if (latest && latest.tree === tree) return { created: false, checkpoint: latest }

  const at = (opts.now ?? new Date()).toISOString()
  const hasIdentity =
    (await deps.runGit(exec, ["var", "GIT_COMMITTER_IDENT"], { cwd: worktreePath, allowFail: true, readOnly: true }))
      .exitCode === 0
  for (let n = (latest?.n ?? 0) + 1, attempt = 0; attempt < 5; n++, attempt++) {
    const message = ["rove checkpoint", n, opts.tabId, at].filter((p) => p !== undefined && p !== "").join(" ")
    const commitArgs = head ? ["commit-tree", tree, "-p", head, "-m", message] : ["commit-tree", tree, "-m", message]
    const commit = await deps.runGit(exec, commitArgs, {
      cwd: worktreePath,
      allowFail: true,
      ...(hasIdentity ? {} : { env: FALLBACK_IDENTITY }),
    })
    const sha = commit.stdout.trim()
    if (commit.exitCode !== 0 || !sha)
      throw new CheckpointError("CHECKPOINT_FAILED", `commit-tree failed: ${commit.stderr.trim()}`)
    const ref = checkpointRef(taskId, n)
    if (
      (await deps.runGit(exec, ["update-ref", ref, sha, ""], { cwd: worktreePath, allowFail: true })).exitCode === 0
    ) {
      await pruneCheckpoints(deps, exec, worktreePath, taskId).catch(() => undefined)
      return {
        created: true,
        checkpoint: { n, ref, commit: sha, tree, at, ...(opts.tabId ? { tabId: opts.tabId } : {}) },
        uncaptured,
      }
    }
  }
  throw new CheckpointError("CHECKPOINT_FAILED", `could not allocate a checkpoint number for ${taskId}`)
}

async function deleteRefs(deps: CheckpointDeps, exec: ExecHost, cwd: string, refs: readonly string[]): Promise<void> {
  for (const ref of refs) await deps.runGit(exec, ["update-ref", "-d", ref], { cwd, allowFail: true })
}

export async function pruneCheckpoints(
  deps: CheckpointDeps,
  exec: ExecHost,
  cwd: string,
  taskId: string,
  keep: number = CHECKPOINT_RETENTION,
): Promise<number> {
  const all = await listCheckpoints(deps, exec, cwd, taskId)
  const doomed = all.slice(0, Math.max(0, all.length - keep))
  await deleteRefs(
    deps,
    exec,
    cwd,
    doomed.map((c) => c.ref),
  )
  return doomed.length
}

export async function deleteTaskCheckpoints(
  deps: CheckpointDeps,
  exec: ExecHost,
  cwd: string,
  taskId: string,
): Promise<number> {
  const all = await listCheckpoints(deps, exec, cwd, taskId)
  await deleteRefs(
    deps,
    exec,
    cwd,
    all.map((c) => c.ref),
  )
  return all.length
}

export async function moveTaskCheckpoints(
  deps: CheckpointDeps,
  exec: ExecHost,
  cwd: string,
  fromId: string,
  toId: string,
): Promise<number> {
  let moved = 0
  for (const c of await listCheckpoints(deps, exec, cwd, fromId)) {
    const created = await deps.runGit(exec, ["update-ref", checkpointRef(toId, c.n), c.commit, ""], {
      cwd,
      allowFail: true,
    })
    if (created.exitCode !== 0) continue
    await deleteRefs(deps, exec, cwd, [c.ref])
    moved++
  }
  return moved
}

export async function rewindTo(
  deps: CheckpointDeps,
  exec: ExecHost,
  worktreePath: string,
  taskId: string,
  n: number,
  opts: { readonly now?: Date } = {},
): Promise<RewindResult> {
  const target = (await listCheckpoints(deps, exec, worktreePath, taskId)).find((c) => c.n === n)
  if (!target) throw new CheckpointError("CHECKPOINT_NOT_FOUND", `task ${taskId} has no checkpoint ${n}`)

  const taken = await takeCheckpoint(deps, exec, worktreePath, taskId, { now: opts.now })
  const undo = taken.checkpoint
  const uncaptured = taken.created ? taken.uncaptured : []

  await withTempIndex(deps, exec, worktreePath, async (gitIdx) => {
    if ((await gitIdx(["read-tree", undo.tree])).exitCode !== 0)
      throw new CheckpointError("CHECKPOINT_FAILED", "read-tree (current) failed")
    const res = await gitIdx(["read-tree", "--reset", "-u", target.tree])
    if (res.exitCode !== 0) throw new CheckpointError("CHECKPOINT_FAILED", `read-tree failed: ${res.stderr.trim()}`)
  })

  const head = await headCommit(deps, exec, worktreePath)
  await deps.runGit(exec, head ? ["reset", "-q"] : ["read-tree", "--empty"], { cwd: worktreePath, allowFail: true })
  return { target, undo, uncaptured }
}
