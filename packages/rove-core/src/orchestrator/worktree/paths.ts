import fs from "node:fs"
import path from "node:path"
import { execHostForRepo } from "@sma1lboy/rove-core/exec/resolve.ts"
import { getRemoteRepoConfig, isRemoteRepoKey } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { getWorktreeBaseOverride } from "@sma1lboy/rove-core/state/repos/worktree-base.ts"
import {
  defaultLocalWorktreesRoot,
  legacyLocalWorktreesRoot,
  managedWorktreeRootsFor as managedWorktreeRootsForBase,
  projectsWorktreesRoot,
  repoWorktreeDirName,
  worktreeRootFor as worktreeRootForBase,
} from "@sma1lboy/rove-daemon/daemon/worktree/worktree-paths.ts"
import { pathWithin } from "@sma1lboy/rove-daemon/path-identity.ts"

export {
  LEGACY_ROVE_WORKTREE_ROOT_SUBPATH,
  REPO_LOCAL_ROVE_WORKTREE_ROOT_SUBPATH,
} from "@sma1lboy/rove-daemon/daemon/worktree/worktree-paths.ts"

export function worktreeRootFor(repo: string): string {
  return worktreeRootForBase(repo, getWorktreeBaseOverride(repo))
}

export function managedWorktreeRootsFor(repo: string): readonly string[] {
  return managedWorktreeRootsForBase(repo, getWorktreeBaseOverride(repo))
}

export function worktreePathFor(repo: string, slug: string, root?: "projects"): string {
  if (!slug || /[/\\\0]/.test(slug)) {
    throw new Error(`worktreePathFor: invalid slug: ${JSON.stringify(slug)}`)
  }
  return path.join(root ? path.join(projectsWorktreesRoot(), repoWorktreeDirName(repo)) : worktreeRootFor(repo), slug)
}

export async function listWorktreeDirNames(repo: string): Promise<string[]> {
  if (isRemoteRepoKey(repo)) {
    const basePath = getRemoteRepoConfig(repo)?.basePath
    if (!basePath) return []
    const names = new Set<string>()
    const host = execHostForRepo(repo)
    const entries = await Promise.all(remoteManagedWorktreeRootsFor(basePath).map((root) => host.readdir(root)))
    for (const list of entries) for (const name of list) names.add(name)
    return [...names]
  }
  const names = new Set<string>()
  for (const root of managedWorktreeRootsFor(repo)) {
    try {
      for (const e of fs.readdirSync(root, { withFileTypes: true })) {
        if (e.isDirectory()) names.add(e.name)
      }
    } catch {}
  }
  return [...names]
}

export function managedWorktreeRootForPath(repo: string, candidate: string): string | null {
  if (!path.isAbsolute(repo) || !path.isAbsolute(candidate)) return null
  const target = canonicalize(candidate)
  for (const rootPath of managedWorktreeRootsFor(repo)) {
    const root = canonicalize(rootPath)
    const rel = pathWithin(root, target)
    if (rel !== null && rel !== "") {
      return rootPath
    }
  }
  return isInRepoWorktreeDir(repo, candidate) ? path.dirname(candidate) : null
}

function isInRepoWorktreeDir(repo: string, candidate: string): boolean {
  return path.basename(path.dirname(candidate)) === repoWorktreeDirName(repo)
}

export function isRoveManagedPath(repo: string, candidate: string): boolean {
  return managedWorktreeRootForPath(repo, candidate) !== null
}

export function isUnderManagedWorktreesRoot(candidate: string, projectDir?: string): boolean {
  if (!path.isAbsolute(candidate)) return false
  if (projectDir && isInRepoWorktreeDir(projectDir, candidate)) return true
  const target = canonicalize(candidate)
  const roots = [getWorktreeBaseOverride(projectDir) ?? "", defaultLocalWorktreesRoot(), legacyLocalWorktreesRoot()]
  for (const rootPath of roots) {
    if (!rootPath) continue
    const root = canonicalize(rootPath)
    const rel = pathWithin(root, target)
    if (rel === null) continue
    if (rel.split("/").filter(Boolean).length === 2) return true
  }
  return false
}

function remoteWorktreeRootFor(basePath: string): string {
  return `${stripTrailingSlash(basePath)}/.rove/worktrees`
}

function remoteManagedWorktreeRootsFor(basePath: string): readonly string[] {
  const base = stripTrailingSlash(basePath)
  return [`${base}/.rove/worktrees`, `${base}/.rove/worktrees`]
}

export function remoteWorktreePathFor(basePath: string, slug: string): string {
  if (!slug || /[/\\\0]/.test(slug)) {
    throw new Error(`remoteWorktreePathFor: invalid slug: ${JSON.stringify(slug)}`)
  }
  return `${remoteWorktreeRootFor(basePath)}/${slug}`
}

export function remoteManagedRootForPath(basePath: string, candidate: string): string | null {
  for (const root of remoteManagedWorktreeRootsFor(basePath)) {
    if (candidate === root || candidate.startsWith(`${root}/`)) return root
  }
  return null
}

function stripTrailingSlash(p: string): string {
  return p.length > 1 && p.endsWith("/") ? p.replace(/\/+$/, "") : p
}

export function requireAbsolute(name: string, value: string): void {
  if (!value || !path.isAbsolute(value)) {
    throw new Error(`${name} must be an absolute path, got: ${JSON.stringify(value)}`)
  }
}

export function canonicalize(p: string): string {
  try {
    return fs.realpathSync(p)
  } catch {
    return path.resolve(p)
  }
}
