import { tmpdir } from "node:os"
import { join } from "node:path"
import { sessionFoldersRoot } from "@sma1lboy/rove-daemon/daemon/worktree/session-folder.ts"
import { pathSyntax, pathWithin, samePath } from "@sma1lboy/rove-daemon/path-identity.ts"
import { homeDir, legacyRoveStateDir, roveStateDir } from "../../env.ts"

export type ProjectRejection =
  | "notAbsolute"
  | "notGitRepo"
  | "temporary"
  | "roveInternal"
  | "insideSandbox"
  | "homeDirectory"

export function isHomeDir(path: string): boolean {
  return !isRemoteKey(path) && samePath(path, homeDir())
}

const THROWAWAY_SEGMENTS = new Set([".dev-sandbox", ".scratch"])

function isRemoteKey(key: string): boolean {
  return key.startsWith("ssh://")
}

function isInside(candidate: string, root: string): boolean {
  return pathWithin(root, candidate) !== null
}

function roveInternalRoots(): readonly string[] {
  return [roveStateDir(), legacyRoveStateDir(), join(homeDir(), ".config", "rove")]
}

export type ProjectIntent = "explicit" | "derived"

export function pathRejection(absPath: string, intent: ProjectIntent = "derived"): ProjectRejection | null {
  const raw = absPath.trim()
  if (!raw) return "notAbsolute"
  if (isRemoteKey(raw)) return null
  const syntax = pathSyntax(raw)
  if (!syntax.isAbsolute(raw)) return "notAbsolute"
  if (isHomeDir(raw)) return "homeDirectory"
  if (
    syntax
      .normalize(raw)
      .split(syntax.sep)
      .some((s) => THROWAWAY_SEGMENTS.has(s))
  )
    return "insideSandbox"
  if (!isInside(raw, join(roveStateDir(), "repos")) && !pathWithin(sessionFoldersRoot(), raw)) {
    for (const root of roveInternalRoots()) {
      if (isInside(raw, root)) return "roveInternal"
    }
  }
  if (intent === "derived" && (isInside(raw, tmpdir()) || isInside(raw, "/tmp") || isInside(raw, "/private/tmp"))) {
    return "temporary"
  }
  return null
}

export function projectRejection(
  absPath: string,
  isRepo?: (p: string) => boolean,
  intent: ProjectIntent = "derived",
): ProjectRejection | null {
  const shape = pathRejection(absPath, intent)
  if (shape) return shape
  const raw = absPath.trim()
  if (isRemoteKey(raw)) return null
  if (isRepo && !isRepo(raw)) return "notGitRepo"
  return null
}

export function rejectionReason(rejection: ProjectRejection): string {
  switch (rejection) {
    case "notAbsolute":
      return "not an absolute path"
    case "notGitRepo":
      return "not a git repository"
    case "temporary":
      return "inside a temporary directory"
    case "roveInternal":
      return "inside Rove's own state directory"
    case "insideSandbox":
      return "inside a sandbox or scratch directory"
    case "homeDirectory":
      return "the home directory is never a project"
  }
}
