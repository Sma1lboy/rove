import path from "node:path"
import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { READ_ONLY_GIT_ENV } from "@sma1lboy/rove-core/lib/git-env.ts"
import { samePath } from "@sma1lboy/rove-daemon/path-identity"
import { type CheckpointDeps, CheckpointError, snapshotTree } from "./checkpoint.ts"
import type { GitRunOpts, GitRunResult } from "./git.ts"
import { canonicalize } from "./paths.ts"

export const SPOTLIGHT_BASELINE_REF = "refs/rove/spotlight/baseline"

const TEMP_INDEX_PREFIX = "rove-spotlight-index-"
const CHECK_IGNORE_CHUNK = 128

const BUSY_MARKERS: Readonly<Record<string, string>> = {
  "rebase-merge": "a rebase",
  "rebase-apply": "a rebase or `git am`",
  MERGE_HEAD: "a merge",
  CHERRY_PICK_HEAD: "a cherry-pick",
  REVERT_HEAD: "a revert",
  BISECT_LOG: "a bisect",
}

const FALLBACK_IDENTITY: Readonly<Record<string, string>> = {
  GIT_AUTHOR_NAME: "Rove",
  GIT_AUTHOR_EMAIL: "rove@localhost",
  GIT_COMMITTER_NAME: "Rove",
  GIT_COMMITTER_EMAIL: "rove@localhost",
}

export type SpotlightErrorCode =
  | "SPOTLIGHT_UNSUPPORTED"
  | "SPOTLIGHT_DIRTY_BASE"
  | "SPOTLIGHT_ACTIVE"
  | "SPOTLIGHT_REFUSED"
  | "SPOTLIGHT_AMBIGUOUS"
  | "SPOTLIGHT_FAILED"

export class SpotlightError extends Error {
  constructor(
    readonly code: SpotlightErrorCode,
    reason: string,
  ) {
    super(`${code}: ${reason}`)
    this.name = "SpotlightError"
  }
}

export const defaultSpotlightDeps: CheckpointDeps = {
  async runGit(exec: ExecHost, args: readonly string[], opts: GitRunOpts): Promise<GitRunResult> {
    const env = opts.readOnly ? { ...opts.env, ...READ_ONLY_GIT_ENV } : opts.env
    const r = await exec.run(["git", ...args], { cwd: opts.cwd, env, onStderr: opts.onStderr })
    return { stdout: r.stdout, stderr: r.stderr, exitCode: r.exitCode }
  },
}

export async function assertSafeWorkTree(
  deps: CheckpointDeps,
  exec: ExecHost,
  cwd: string,
): Promise<{ gitDir: string; commonDir: string }> {
  const out = await deps.runGit(exec, ["rev-parse", "--show-toplevel", "--git-dir", "--git-common-dir"], {
    cwd,
    allowFail: true,
    readOnly: true,
  })
  const [toplevel, rawGitDir, rawCommonDir] = out.stdout.trim().split("\n")
  if (out.exitCode !== 0 || !toplevel || !rawGitDir || !rawCommonDir) {
    throw new SpotlightError("SPOTLIGHT_REFUSED", `${cwd} is not a git work tree`)
  }
  if (!samePath(canonicalize(cwd), canonicalize(toplevel))) {
    throw new SpotlightError("SPOTLIGHT_REFUSED", `${cwd} is not the root of its git work tree (${toplevel})`)
  }
  const gitDir = path.resolve(cwd, rawGitDir)
  const commonDir = canonicalize(path.resolve(cwd, rawCommonDir))
  const busy = (await exec.readdir(gitDir)).find((name) => Object.hasOwn(BUSY_MARKERS, name))
  if (busy) {
    throw new SpotlightError(
      "SPOTLIGHT_REFUSED",
      `${BUSY_MARKERS[busy]} is in progress in ${cwd} (${busy}); finish or abort it first`,
    )
  }
  const unmerged = await deps.runGit(exec, ["ls-files", "--unmerged"], { cwd, allowFail: true, readOnly: true })
  if (unmerged.exitCode !== 0) {
    throw new SpotlightError("SPOTLIGHT_FAILED", `git ls-files --unmerged failed in ${cwd}`)
  }
  if (unmerged.stdout.trim()) {
    throw new SpotlightError("SPOTLIGHT_REFUSED", `${cwd} has unresolved merge conflicts in its index`)
  }
  return { gitDir, commonDir }
}

async function withTempIndex<T>(
  deps: CheckpointDeps,
  exec: ExecHost,
  cwd: string,
  body: (gitIdx: (args: readonly string[], extraEnv?: Record<string, string>) => Promise<GitRunResult>) => Promise<T>,
): Promise<T> {
  const name = `${TEMP_INDEX_PREFIX}${process.pid}-${Math.random().toString(36).slice(2, 8)}`
  const indexPath = (
    await deps.runGit(exec, ["rev-parse", "--git-path", name], { cwd, allowFail: true, readOnly: true })
  ).stdout.trim()
  if (!indexPath) throw new SpotlightError("SPOTLIGHT_FAILED", `${cwd} is not a git work tree`)
  try {
    return await body((args, extraEnv) =>
      deps.runGit(exec, args, { cwd, allowFail: true, env: { GIT_INDEX_FILE: indexPath, ...extraEnv } }),
    )
  } finally {
    await exec.run(["rm", "-f", indexPath], { cwd }).catch(() => undefined)
  }
}

export async function headCommit(deps: CheckpointDeps, exec: ExecHost, cwd: string): Promise<string> {
  const out = await deps.runGit(exec, ["rev-parse", "--verify", "-q", "HEAD"], { cwd, allowFail: true, readOnly: true })
  return out.exitCode === 0 ? out.stdout.trim() : ""
}

export async function snapshotWorkTree(
  deps: CheckpointDeps,
  exec: ExecHost,
  cwd: string,
  head: string,
): Promise<{ tree: string; uncaptured: string[] }> {
  try {
    return await snapshotTree(deps, exec, cwd, head)
  } catch (err) {
    if (err instanceof CheckpointError) {
      throw new SpotlightError(
        err.code === "CHECKPOINT_REFUSED" ? "SPOTLIGHT_REFUSED" : "SPOTLIGHT_FAILED",
        err.message,
      )
    }
    throw err
  }
}

export async function applyTree(
  deps: CheckpointDeps,
  exec: ExecHost,
  repoPath: string,
  fromTree: string,
  toTree: string,
): Promise<void> {
  if (fromTree === toTree) return
  await withTempIndex(deps, exec, repoPath, async (gitIdx) => {
    const seeded = await gitIdx(["read-tree", fromTree])
    if (seeded.exitCode !== 0) {
      throw new SpotlightError("SPOTLIGHT_FAILED", `read-tree (current) failed: ${seeded.stderr.trim()}`)
    }
    await gitIdx(["update-index", "-q", "--refresh"])
    const applied = await gitIdx(["read-tree", "--reset", "-u", toTree])
    if (applied.exitCode !== 0) {
      throw new SpotlightError("SPOTLIGHT_FAILED", `read-tree failed: ${applied.stderr.trim()}`)
    }
  })
}

export async function allPathsIgnored(
  deps: CheckpointDeps,
  exec: ExecHost,
  worktreePath: string,
  paths: readonly string[],
): Promise<boolean> {
  if (paths.length === 0) return true
  const normalized = paths.map((p) => p.replaceAll("\\", "/").replace(/^\.\/+/, "")).filter(Boolean)
  if (normalized.length === 0) return true
  for (let i = 0; i < normalized.length; i += CHECK_IGNORE_CHUNK) {
    const chunk = normalized.slice(i, i + CHECK_IGNORE_CHUNK)
    const out = await deps.runGit(exec, ["check-ignore", "-z", "--", ...chunk], {
      cwd: worktreePath,
      allowFail: true,
      readOnly: true,
    })
    if (out.exitCode !== 0) return false
    const ignored = new Set(out.stdout.split("\0").filter(Boolean))
    if (chunk.some((entry) => !ignored.has(entry))) return false
  }
  return true
}

export async function baselineTreeOf(deps: CheckpointDeps, exec: ExecHost, repoPath: string): Promise<string | null> {
  const out = await deps.runGit(exec, ["rev-parse", "--verify", "-q", `${SPOTLIGHT_BASELINE_REF}^{tree}`], {
    cwd: repoPath,
    allowFail: true,
    readOnly: true,
  })
  return out.exitCode === 0 && out.stdout.trim() ? out.stdout.trim() : null
}

export async function writeBaselineRef(
  deps: CheckpointDeps,
  exec: ExecHost,
  repoPath: string,
  baseTree: string,
  baseHead: string,
  workspaceTaskId: string,
  startedAt: string,
): Promise<void> {
  const hasIdentity =
    (await deps.runGit(exec, ["var", "GIT_COMMITTER_IDENT"], { cwd: repoPath, allowFail: true, readOnly: true }))
      .exitCode === 0
  const message = `rove spotlight ${workspaceTaskId} ${baseHead} ${startedAt}`
  const commit = await deps.runGit(exec, ["commit-tree", baseTree, "-p", baseHead, "-m", message], {
    cwd: repoPath,
    allowFail: true,
    ...(hasIdentity ? {} : { env: FALLBACK_IDENTITY }),
  })
  const sha = commit.stdout.trim()
  if (commit.exitCode !== 0 || !sha) {
    throw new SpotlightError("SPOTLIGHT_FAILED", `commit-tree failed: ${commit.stderr.trim()}`)
  }
  const updated = await deps.runGit(exec, ["update-ref", SPOTLIGHT_BASELINE_REF, sha], {
    cwd: repoPath,
    allowFail: true,
  })
  if (updated.exitCode !== 0) {
    throw new SpotlightError("SPOTLIGHT_FAILED", `update-ref failed: ${updated.stderr.trim()}`)
  }
}

export async function restoreMainRepo(
  deps: CheckpointDeps,
  exec: ExecHost,
  repoPath: string,
  baseTree: string,
  baselineRef: string,
): Promise<void> {
  await assertSafeWorkTree(deps, exec, repoPath)
  const head = await headCommit(deps, exec, repoPath)
  const { tree: currentTree } = await snapshotWorkTree(deps, exec, repoPath, head)
  if (currentTree !== baseTree) {
    await applyTree(deps, exec, repoPath, currentTree, baseTree)
  }
  await deps.runGit(exec, head ? ["reset", "-q"] : ["read-tree", "--empty"], {
    cwd: repoPath,
    allowFail: true,
  })
  await deps.runGit(exec, ["update-ref", "-d", baselineRef], { cwd: repoPath, allowFail: true })
}
