
import { readFileSync, statSync } from "node:fs"
import { isAbsolute, join, resolve } from "node:path"

export const DEFAULT_BASE_REF_CANDIDATES = ["origin/main", "origin/master", "main", "master"] as const

export interface GitDirs {
  readonly gitDir: string
  readonly commonDir: string
}

function mtime(path: string): number | null {
  const st = statSync(path, { throwIfNoEntry: false })
  return st ? st.mtimeMs : null
}

function readText(path: string): string | null {
  try {
    return readFileSync(path, "utf8")
  } catch {
    return null
  }
}

const dirsCache = new Map<string, { stamp: string; dirs: GitDirs | null }>()

export function resolveGitDirs(worktreePath: string): GitDirs | null {
  const dotGit = join(worktreePath, ".git")
  const st = statSync(dotGit, { throwIfNoEntry: false })
  if (!st) return null
  const stamp = `${st.ino}:${st.mtimeMs}:${st.size}`
  const hit = dirsCache.get(worktreePath)
  if (hit?.stamp === stamp) return hit.dirs
  if (dirsCache.size >= 4096) dirsCache.clear()
  const dirs = readGitDirs(worktreePath, dotGit, st.isDirectory())
  dirsCache.set(worktreePath, { stamp, dirs })
  return dirs
}

function readGitDirs(worktreePath: string, dotGit: string, isDir: boolean): GitDirs | null {
  let gitDir = dotGit
  if (!isDir) {
    const pointer = readText(dotGit)
      ?.match(/^gitdir:\s*(.+)$/m)?.[1]
      ?.trim()
    if (!pointer) return null
    gitDir = isAbsolute(pointer) ? pointer : resolve(worktreePath, pointer)
  }
  const common = readText(join(gitDir, "commondir"))?.trim()
  const commonDir = common ? (isAbsolute(common) ? common : resolve(gitDir, common)) : gitDir
  return { gitDir, commonDir }
}

function refNameCandidates(ref: string): string[] {
  if (ref.startsWith("refs/")) return [ref]
  return [`refs/remotes/${ref}`, `refs/heads/${ref}`]
}

function looseRefPaths(dirs: GitDirs, ref: string): string[] {
  const out: string[] = []
  for (const name of refNameCandidates(ref)) {
    out.push(join(dirs.gitDir, name))
    if (dirs.commonDir !== dirs.gitDir) out.push(join(dirs.commonDir, name))
  }
  return out
}

export function readRefSha(dirs: GitDirs, ref: string): string | null {
  for (const path of looseRefPaths(dirs, ref)) {
    const raw = readText(path)?.trim()
    if (raw && /^[0-9a-f]{40,64}$/.test(raw)) return raw
  }
  const packed = readText(join(dirs.commonDir, "packed-refs"))
  if (!packed) return null
  const wanted = new Set(refNameCandidates(ref))
  for (const line of packed.split("\n")) {
    if (!line || line.startsWith("#") || line.startsWith("^")) continue
    const [sha, name] = line.split(" ", 2)
    if (sha && name && wanted.has(name.trim())) return sha
  }
  return null
}

export function readHeadSha(dirs: GitDirs): string | null {
  const head = readText(join(dirs.gitDir, "HEAD"))?.trim()
  if (!head) return null
  if (/^[0-9a-f]{40,64}$/.test(head)) return head
  const ref = head.match(/^ref:\s*(.+)$/)?.[1]?.trim()
  return ref ? readRefSha(dirs, ref) : null
}

export function worktreeFingerprint(worktreePath: string, baseRef?: string): string | null {
  try {
    const dirs = resolveGitDirs(worktreePath)
    if (!dirs) return null
    const head = readText(join(dirs.gitDir, "HEAD"))?.trim()
    if (!head) return null
    const parts: (number | string | null)[] = [
      head,
      mtime(worktreePath),
      mtime(join(dirs.gitDir, "index")),
      mtime(join(dirs.gitDir, "HEAD")),
      mtime(join(dirs.gitDir, "FETCH_HEAD")),
      mtime(join(dirs.commonDir, "FETCH_HEAD")),
      mtime(join(dirs.commonDir, "packed-refs")),
    ]
    const headRef = head.match(/^ref:\s*(.+)$/)?.[1]?.trim()
    if (headRef) for (const path of looseRefPaths(dirs, headRef)) parts.push(mtime(path))
    parts.push(mtime(join(dirs.commonDir, "refs/remotes/origin/HEAD")))
    for (const ref of baseRef ? [baseRef] : DEFAULT_BASE_REF_CANDIDATES) {
      for (const path of looseRefPaths(dirs, ref)) parts.push(mtime(path))
    }
    return parts.join("|")
  } catch {
    return null
  }
}
