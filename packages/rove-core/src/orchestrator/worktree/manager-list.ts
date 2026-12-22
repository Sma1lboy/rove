import fs from "node:fs"
import path from "node:path"
import type { AdoptableWorktree, WorktreeInfo } from "../../types/worktree.ts"
import { PROBE_CONCURRENCY, mapWithLimit } from "./concurrency.ts"
import type { ExecCtx } from "./exec-deps.ts"
import {
  canonicalize,
  isRoveManagedPath,
  managedWorktreeRootForPath,
  remoteManagedRootForPath,
  requireAbsolute,
} from "./paths.ts"
import { parseWorktreeListPorcelain } from "./worktree-list.ts"

export interface ListDeps {
  ctxFor(repoKey: string): ExecCtx
  runGitStdout(ctx: ExecCtx, args: readonly string[]): Promise<string>
  runGitStdoutAt(ctx: ExecCtx, cwd: string, args: readonly string[]): Promise<string>
  isDirty(worktreePath: string): Promise<boolean>
}

async function lastActivityMs(deps: ListDeps, ctx: ExecCtx, worktreePath: string): Promise<number> {
  try {
    const stdout = await deps.runGitStdoutAt(ctx, worktreePath, ["log", "-1", "--format=%ct"])
    const secs = Number.parseInt(stdout.trim(), 10)
    if (Number.isFinite(secs) && secs > 0) return secs * 1000
  } catch {}
  if (!ctx.exec.isRemote) {
    try {
      return fs.statSync(worktreePath).mtimeMs
    } catch {}
  }
  return 0
}

export async function listBranchNames(deps: ListDeps, repo: string): Promise<readonly string[]> {
  const ctx = deps.ctxFor(repo)
  requireAbsolute("repo", ctx.dir)
  let stdout: string
  try {
    stdout = await deps.runGitStdout(ctx, ["for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes/origin"])
  } catch {
    return []
  }
  const names = new Set<string>()
  for (const line of stdout.split("\n")) {
    const name = line.trim().replace(/^refs\/(?:heads|remotes\/origin)\//, "")
    if (name && name !== "HEAD") names.add(name)
  }
  return [...names]
}

export async function listManaged(deps: ListDeps, repo: string): Promise<readonly WorktreeInfo[]> {
  const ctx = deps.ctxFor(repo)
  requireAbsolute("repo", ctx.dir)
  const all = parseWorktreeListPorcelain(await deps.runGitStdout(ctx, ["worktree", "list", "--porcelain"]))

  const kept: {
    readonly callerPath: string
    readonly probePath: string
    readonly branch: string
    readonly head: string
  }[] = []
  for (const entry of all) {
    if (!entry.path) continue
    const callerRoot = ctx.remote
      ? remoteManagedRootForPath(ctx.dir, entry.path)
      : managedWorktreeRootForPath(repo, entry.path)
    if (!callerRoot) continue
    if (!entry.branch || entry.detached) continue
    const rel = path.relative(canonicalize(callerRoot), canonicalize(entry.path))
    kept.push({
      callerPath: path.join(callerRoot, rel),
      probePath: entry.path,
      branch: entry.branch,
      head: entry.head ?? "",
    })
  }
  return mapWithLimit(kept, PROBE_CONCURRENCY, async (e) => ({
    path: e.callerPath,
    branch: e.branch,
    head: e.head,
    dirty: await deps.isDirty(e.probePath).catch(() => null),
  }))
}

export async function listAllAdoptable(
  deps: ListDeps,
  repo: string,
  wanted: (path: string) => boolean = () => true,
): Promise<readonly AdoptableWorktree[]> {
  const ctx = deps.ctxFor(repo)
  const adoptable = (await adoptablePaths(deps, ctx)).filter((entry) => wanted(entry.path))
  const infos = await mapWithLimit(adoptable, PROBE_CONCURRENCY, async (entry) => {
    const [dirty, activityMs] = await Promise.all([
      deps.isDirty(entry.path).catch(() => null),
      lastActivityMs(deps, ctx, entry.path),
    ])
    return {
      path: entry.path,
      branch: entry.branch,
      head: entry.head,
      dirty,
      roveManaged: ctx.remote
        ? remoteManagedRootForPath(ctx.dir, entry.path) !== null
        : isRoveManagedPath(repo, entry.path),
      lastActivityMs: activityMs,
    }
  })
  infos.sort((a, b) => b.lastActivityMs - a.lastActivityMs)
  return infos
}

export async function adoptablePaths(
  deps: ListDeps,
  ctx: ExecCtx,
): Promise<{ readonly path: string; readonly branch: string; readonly head: string }[]> {
  requireAbsolute("repo", ctx.dir)
  const all = parseWorktreeListPorcelain(await deps.runGitStdout(ctx, ["worktree", "list", "--porcelain"]))
  const canon = (p: string): string => (ctx.remote ? p : canonicalize(p))
  const canonRepo = canon(ctx.dir)
  const canonMain = all.find((entry) => entry.path)?.path
  const canonMainPath = canonMain ? canon(canonMain) : null
  const kept: { readonly path: string; readonly branch: string; readonly head: string }[] = []
  for (const entry of all) {
    if (!entry.path) continue
    if (entry.bare) continue
    if (!entry.branch || entry.detached) continue
    const canonEntry = canon(entry.path)
    if (canonMainPath !== null && canonEntry === canonMainPath) continue
    if (canonEntry === canonRepo) continue
    kept.push({ path: entry.path, branch: entry.branch, head: entry.head ?? "" })
  }
  return kept
}

export async function unreadableWorktreeNames(deps: ListDeps, ctx: ExecCtx): Promise<readonly string[]> {
  if (ctx.remote) return []
  requireAbsolute("repo", ctx.dir)
  let adminRoot: string
  try {
    const common = (await deps.runGitStdout(ctx, ["rev-parse", "--git-common-dir"])).trim()
    if (!common) return []
    adminRoot = path.join(path.resolve(ctx.dir, common), "worktrees")
  } catch {
    return []
  }
  let names: string[]
  try {
    names = fs
      .readdirSync(adminRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
  } catch {
    return []
  }
  if (names.length === 0) return []
  let listed: string
  try {
    listed = await deps.runGitStdout(ctx, ["worktree", "list", "--porcelain"])
  } catch {
    return []
  }
  const reported = new Set(
    parseWorktreeListPorcelain(listed)
      .filter((entry) => entry.path)
      .map((entry) => canonicalize(entry.path as string)),
  )
  const missing: string[] = []
  for (const name of names) {
    let gitdir: string
    try {
      gitdir = fs.readFileSync(path.join(adminRoot, name, "gitdir"), "utf8").trim()
    } catch {
      missing.push(name)
      continue
    }
    if (gitdir && !reported.has(canonicalize(path.dirname(gitdir)))) missing.push(name)
  }
  return missing
}
