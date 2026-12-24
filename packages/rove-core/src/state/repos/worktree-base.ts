import {
  PROJECT_DIR_TOKEN,
  WORKTREE_BASE_KEY,
  hasProjectDirToken,
  normalizeWorktreeBase,
} from "@sma1lboy/rove-daemon/daemon/worktree/worktree-paths.ts"
import { loadStateFile } from "../store.ts"

export { PROJECT_DIR_TOKEN, WORKTREE_BASE_KEY, hasProjectDirToken, normalizeWorktreeBase }

export const WORKTREE_BASE_CUSTOM_KEY = "worktree.basePath.custom"

export const PROJECT_SIBLING_BASE = `${PROJECT_DIR_TOKEN}/..`

export type WorktreeBaseKind = "default" | "nextToProject" | "custom"

export function worktreeBaseKindOf(raw: string): WorktreeBaseKind {
  const trimmed = raw.trim()
  if (!trimmed) return "default"
  if (trimmed.replace(/\/+$/, "") === PROJECT_SIBLING_BASE) return "nextToProject"
  return "custom"
}

export function getWorktreeBaseOverride(projectDir?: string): string | null {
  const value = loadStateFile()[WORKTREE_BASE_KEY]
  return normalizeWorktreeBase(typeof value === "string" ? value : null, projectDir)
}
