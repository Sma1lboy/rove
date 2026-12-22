import { getRemoteRepoConfig, isRemoteRepoKey, resolveRepoRoot } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { canonicalize } from "./worktree/paths.ts"

export const canonPath = canonicalize

export function randomDirTaskSuffix(): string {
  return Math.random().toString(36).slice(2, 6).padEnd(4, "0")
}

export function titleFromRepo(repo: string): string {
  const segs = repo.split(/[/\\]/).filter(Boolean)
  return segs.length > 0 ? (segs[segs.length - 1] ?? repo) : repo
}

export function normalizeMainRepo(repo: string): { repo: string; key: string } {
  const normalized = resolveRepoRoot(repo)
  return {
    repo: normalized,
    key: isRemoteRepoKey(normalized) ? normalized : canonPath(normalized),
  }
}

export function repoWorkingDir(repo: string): string {
  return getRemoteRepoConfig(repo)?.basePath ?? repo
}
