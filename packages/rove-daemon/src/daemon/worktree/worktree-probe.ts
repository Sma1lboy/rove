
import { lstatSync, readFileSync, realpathSync, statSync } from "node:fs"
import { dirname, isAbsolute, join, resolve } from "node:path"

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

export function outsideGit(path: string): boolean {
  try {
    let dir = realpathSync(path)
    while (!lstatSync(join(dir, ".git"), { throwIfNoEntry: false })) {
      const up = dirname(dir)
      if (up === dir) return true
      dir = up
    }
    return false
  } catch {
    return false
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

const OWN_REFS = /^refs\/(bisect|worktree|rewritten)\//

function looseRefPaths(dirs: GitDirs, ref: string): string[] {
  const out: string[] = []
  const linked = dirs.commonDir !== dirs.gitDir
  for (const name of refNameCandidates(ref)) {
    if (!linked || OWN_REFS.test(name)) out.push(join(dirs.gitDir, name))
    if (linked) out.push(join(dirs.commonDir, name))
  }
  return out
}

const packedCache = new Map<string, { stamp: string; refs: ReadonlyMap<string, string> }>()
const NO_REFS: ReadonlyMap<string, string> = new Map()

function packedRefs(commonDir: string): ReadonlyMap<string, string> {
  const path = join(commonDir, "packed-refs")
  const st = statSync(path, { throwIfNoEntry: false })
  if (!st) return NO_REFS
  const stamp = `${st.ino}:${st.mtimeMs}:${st.size}`
  const hit = packedCache.get(commonDir)
  if (hit?.stamp === stamp) return hit.refs
  const refs = new Map<string, string>()
  for (const line of readText(path)?.split("\n") ?? []) {
    if (!line || line.startsWith("#") || line.startsWith("^")) continue
    const [sha, name] = line.split(" ", 2)
    if (sha && name) refs.set(name.trim(), sha)
  }
  if (packedCache.size >= 256) packedCache.clear()
  packedCache.set(commonDir, { stamp, refs })
  return refs
}

export function readRefSha(dirs: GitDirs, ref: string): string | null {
  for (const path of looseRefPaths(dirs, ref)) {
    const raw = readText(path)?.trim()
    if (raw && /^[0-9a-f]{40,64}$/.test(raw)) return raw
  }
  const packed = packedRefs(dirs.commonDir)
  for (const name of refNameCandidates(ref)) {
    const sha = packed.get(name)
    if (sha) return sha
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

export type SharedRefs = Map<string, string | null>

export function worktreeFingerprint(
  worktreePath: string,
  baseRef?: string,
  seen: SharedRefs = new Map(),
): string | null {
  try {
    const dirs = resolveGitDirs(worktreePath)
    if (!dirs) return null
    const head = readText(join(dirs.gitDir, "HEAD"))?.trim()
    if (!head) return null
    const once = (name: string, read: () => string | null): string | null => {
      const key = `${dirs.commonDir}\0${name}`
      let value = seen.get(key)
      if (value === undefined) {
        value = read()
        seen.set(key, value)
      }
      return value
    }
    const headRef = head.match(/^ref:\s*(.+)$/)?.[1]?.trim()
    const parts: (number | string | null)[] = [
      head,
      headRef ? readRefSha(dirs, headRef) : null,
      mtime(worktreePath),
      mtime(join(dirs.gitDir, "index")),
      once("reftable", () => String(mtime(join(dirs.commonDir, "reftable/tables.list")))),
      once("origin/HEAD", () => readText(join(dirs.commonDir, "refs/remotes/origin/HEAD"))),
    ]
    for (const ref of baseRef ? [baseRef] : DEFAULT_BASE_REF_CANDIDATES) {
      parts.push(once(`ref ${ref}`, () => readRefSha(dirs, ref)))
    }
    return parts.join("|")
  } catch {
    return null
  }
}
