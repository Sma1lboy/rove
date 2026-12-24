import { lstatSync, readdirSync, realpathSync } from "node:fs"
import { join } from "node:path"
import { isGitRepo, resolveRepoRoot } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { pathWithin, samePath } from "@sma1lboy/rove-daemon/path-identity.ts"

export interface LinkedRepo {
  readonly name: string
  readonly path: string
}

export function scanLinkedRepos(workspaceDir: string): LinkedRepo[] {
  let workspace: string
  let names: string[]
  try {
    workspace = realpathSync(workspaceDir)
    names = readdirSync(workspaceDir)
  } catch {
    return []
  }
  const out: LinkedRepo[] = []
  for (const name of names.sort()) {
    const entry = join(workspaceDir, name)
    try {
      if (!lstatSync(entry).isSymbolicLink()) continue
      const target = realpathSync(entry)
      if (pathWithin(workspace, target) !== null) continue
      if (isGitRepo(target) && samePath(resolveRepoRoot(target), target)) out.push({ name, path: target })
    } catch {}
  }
  return out
}
