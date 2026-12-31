import { isGitRepo, isRemoteRepoKey } from "@sma1lboy/rove-core/state/repos/repos.ts"
import type { Task, TaskExtraRepo } from "@sma1lboy/rove-core/types/task.ts"
import { MULTI_REPO_CAP, repoNameOf, uniqueRepoName } from "@sma1lboy/rove-daemon/task-tree.ts"
import { uniqueBranchName } from "./branch-style.ts"
import { canonPath, normalizeMainRepo } from "./core-helpers.ts"
import { ExtraRepoNotGitError, RemoteExtraUnsupportedError, RepoDuplicateError, TooManyReposError } from "./errors.ts"
import type { WorkspaceBackend } from "./workspace/types.ts"
import type { GitWorktreeManager } from "./worktree/manager.ts"
import type { SlugAllocator } from "./worktree/slug-allocator.ts"

export interface ExtraRepoInput {
  readonly repo: string
  readonly baseRef?: string
}

export function planExtraRepos(primary: string, inputs: readonly ExtraRepoInput[]): TaskExtraRepo[] {
  if (inputs.length === 0) return []
  if (1 + inputs.length > MULTI_REPO_CAP) throw new TooManyReposError(1 + inputs.length, MULTI_REPO_CAP)
  if (isRemoteRepoKey(primary)) throw new RemoteExtraUnsupportedError(primary)
  const seen = new Set([canonPath(primary)])
  const names = new Set([repoNameOf(primary)])
  return inputs.map((input) => {
    if (isRemoteRepoKey(input.repo)) throw new RemoteExtraUnsupportedError(input.repo)
    const { repo } = normalizeMainRepo(input.repo)
    if (!isGitRepo(repo)) throw new ExtraRepoNotGitError(input.repo)
    if (seen.has(canonPath(repo))) throw new RepoDuplicateError(repo)
    seen.add(canonPath(repo))
    const name = uniqueRepoName(repoNameOf(repo), names)
    names.add(name)
    const baseRef = input.baseRef?.trim()
    return { name, repo, branch: "", worktreePath: "", ...(baseRef ? { baseRef } : {}) }
  })
}

export interface CreatedWorktree {
  readonly path: string
  readonly fresh?: { readonly repo: string; readonly branch: string }
}

export async function rollbackWorktree(backend: WorkspaceBackend, created: CreatedWorktree): Promise<void> {
  try {
    await backend.dispose(
      { path: created.path, ...created.fresh },
      created.fresh ? { force: true, deleteBranch: true } : { force: true },
    )
  } catch (err) {
    console.error(`[rove] ensureWorktree rollback failed for ${created.path}:`, err)
  }
}

export async function extrasToMaterialise(
  worktrees: GitWorktreeManager,
  extras: readonly TaskExtraRepo[] | undefined,
): Promise<TaskExtraRepo[]> {
  const missing: TaskExtraRepo[] = []
  for (const extra of extras ?? []) {
    if (!extra.worktreePath || !(await worktrees.pathExists(extra.worktreePath))) missing.push(extra)
  }
  return missing
}

export function scaleProgress(
  onProgress: ((percent: number) => void) | undefined,
  step: number,
  total: number,
): ((percent: number) => void) | undefined {
  return onProgress && ((percent) => onProgress(Math.floor(((step + percent / 100) / total) * 100)))
}

export interface MaterialisedExtras {
  readonly extraRepos: TaskExtraRepo[]
  readonly created: readonly CreatedWorktree[]
  readonly slugs: readonly { readonly repo: string; readonly slug: string }[]
}

export interface MaterialiseExtrasOpts {
  readonly worktrees: GitWorktreeManager
  readonly backend: WorkspaceBackend
  readonly slugs: SlugAllocator
  readonly task: Task
  readonly branch: string
  readonly progressFor: (extraIndex: number) => ((percent: number) => void) | undefined
}

export async function materialiseExtras(opts: MaterialiseExtrasOpts): Promise<MaterialisedExtras> {
  const { worktrees, backend, slugs, task } = opts
  const callerNamed = task.branch !== ""
  const created: CreatedWorktree[] = []
  const picked: { repo: string; slug: string }[] = []
  const done = new Map<string, TaskExtraRepo>()
  const missing = await extrasToMaterialise(worktrees, task.extraRepos)
  try {
    for (const [index, extra] of missing.entries()) {
      if (extra.worktreePath) await worktrees.forgetMissing(extra.repo, extra.worktreePath)
      const names = await worktrees.listBranchNames(extra.repo)
      const branch =
        extra.branch ||
        (callerNamed || !names.includes(opts.branch)
          ? opts.branch
          : uniqueBranchName(opts.branch, new Set(names), task.id))
      const slug = await slugs.allocate(extra.repo)
      picked.push({ repo: extra.repo, slug })
      const info = await backend.materialize({
        repo: extra.repo,
        slug,
        branch,
        baseRef: extra.baseRef,
        onProgress: opts.progressFor(index),
      })
      created.push({
        path: info.path,
        ...(names.includes(branch) ? {} : { fresh: { repo: extra.repo, branch } }),
      })
      done.set(extra.name, { ...extra, branch, worktreePath: info.path })
    }
  } catch (err) {
    for (const wt of created.reverse()) await rollbackWorktree(backend, wt)
    for (const { repo, slug } of picked) slugs.cancel(repo, slug)
    throw err
  }
  return {
    extraRepos: (task.extraRepos ?? []).map((e) => done.get(e.name) ?? e),
    created,
    slugs: picked,
  }
}
