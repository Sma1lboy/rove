import { readFileSync } from "node:fs"
import { join } from "node:path"

export const REPO_CONFIG_DIRS = [".rove"] as const

function repoConfigCandidates(repoDir: string, filename: string): string[] {
  return REPO_CONFIG_DIRS.map((dir) => join(repoDir, dir, filename))
}

export function readFirstNonEmptyRepoFile(repoDir: string, filename: string): string | undefined {
  for (const candidate of repoConfigCandidates(repoDir, filename)) {
    if (isNonEmptyRepoFile(candidate)) return readFileSync(candidate, "utf8")
  }
  return undefined
}

export function isNonEmptyRepoFile(absolutePath: string): boolean {
  try {
    return readFileSync(absolutePath, "utf8").trim().length > 0
  } catch {
    return false
  }
}
