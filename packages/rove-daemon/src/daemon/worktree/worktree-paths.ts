import { preRenameStateDir } from "../infra/pre-rename-runtime.ts"

import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import path from "node:path"
import { ROVE_STATE_DIR_BASENAME } from "../../compat-env.ts"
import { defaultUiPrefsStatePath, resolveProductHomeDir } from "../infra/product-paths.ts"

const WORKTREE_ROOT_DIR = "worktrees"

export const REPO_LOCAL_ROVE_WORKTREE_ROOT_SUBPATH = ".rove/worktrees"
export const LEGACY_ROVE_WORKTREE_ROOT_SUBPATH = ".claude/worktrees"

export const REPO_LOCAL_MANAGED_WORKTREE_ROOT_SUBPATHS = [
  REPO_LOCAL_ROVE_WORKTREE_ROOT_SUBPATH,
  LEGACY_ROVE_WORKTREE_ROOT_SUBPATH,
] as const

export const WORKTREE_BASE_KEY = "worktree.basePath"

export const PROJECT_DIR_TOKEN = "$project_dir"

export function repoWorktreeDirName(repo: string): string {
  const base = path.basename(repo) || "repo"
  const safeBase = base.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "repo"
  const hash = createHash("sha1").update(path.resolve(repo)).digest("hex").slice(0, 12)
  return `${safeBase}-${hash}`
}

export function hasProjectDirToken(raw: string): boolean {
  const trimmed = raw.trim()
  return (
    trimmed === PROJECT_DIR_TOKEN ||
    trimmed.startsWith(`${PROJECT_DIR_TOKEN}/`) ||
    (process.platform === "win32" && trimmed.startsWith(`${PROJECT_DIR_TOKEN}\\`))
  )
}

export function normalizeWorktreeBase(raw: string | undefined | null, projectDir?: string): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (hasProjectDirToken(trimmed)) {
    if (!projectDir) return null
    const rest = trimmed.slice(PROJECT_DIR_TOKEN.length).replace(process.platform === "win32" ? /^[/\\]+/ : /^\/+/, "")
    return path.resolve(projectDir, rest)
  }
  const home = resolveProductHomeDir()
  if (trimmed === "~") return home
  const tilde = trimmed.startsWith("~/") || (process.platform === "win32" && trimmed.startsWith("~\\"))
  const expanded = tilde ? path.join(home, trimmed.slice(2)) : trimmed
  return path.isAbsolute(expanded) ? expanded : path.resolve(home, expanded)
}

export function readWorktreeBaseOverride(projectDir?: string): string | null {
  try {
    const raw = JSON.parse(readFileSync(defaultUiPrefsStatePath(), "utf8")) as unknown
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
    const value = (raw as Record<string, unknown>)[WORKTREE_BASE_KEY]
    return normalizeWorktreeBase(typeof value === "string" ? value : null, projectDir)
  } catch {
    return null
  }
}

export function defaultLocalWorktreesRoot(): string {
  return path.join(resolveProductHomeDir(), ROVE_STATE_DIR_BASENAME, WORKTREE_ROOT_DIR)
}

export function projectsWorktreesRoot(): string {
  return path.join(resolveProductHomeDir(), ROVE_STATE_DIR_BASENAME, "projects")
}

export function legacyLocalWorktreesRoot(): string {
  return path.join(preRenameStateDir(resolveProductHomeDir()), WORKTREE_ROOT_DIR)
}

export function worktreeRootFor(repo: string, override: string | null): string {
  if (!path.isAbsolute(repo)) {
    throw new Error(`worktreeRootFor: repo must be an absolute path, got: ${repo}`)
  }
  return path.join(override ?? defaultLocalWorktreesRoot(), repoWorktreeDirName(repo))
}

export function managedWorktreeRootsFor(repo: string, override: string | null): readonly string[] {
  if (!path.isAbsolute(repo)) {
    throw new Error(`managedWorktreeRootsFor: repo must be an absolute path, got: ${repo}`)
  }
  const dirName = repoWorktreeDirName(repo)
  return [
    ...new Set([
      worktreeRootFor(repo, override),
      path.join(defaultLocalWorktreesRoot(), dirName),
      path.join(projectsWorktreesRoot(), dirName),
      path.join(legacyLocalWorktreesRoot(), dirName),
      ...REPO_LOCAL_MANAGED_WORKTREE_ROOT_SUBPATHS.map((subpath) => path.join(repo, subpath)),
    ]),
  ]
}
