import { type Stats, lstatSync, readFileSync, realpathSync, statSync } from "node:fs"
import path from "node:path"

export type GitWorktreeProbe =
  | { readonly kind: "fallback" }
  | { readonly kind: "not-git" }
  | {
      readonly kind: "worktree"
      readonly toplevel: string
      readonly realStart: string
      readonly mainRoot: string | null
    }

const GIT_ENV_OVERRIDES = [
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_CEILING_DIRECTORIES",
  "GIT_COMMON_DIR",
  "GIT_DISCOVERY_ACROSS_FILESYSTEM",
  "GIT_CONFIG_PARAMETERS",
  "GIT_CONFIG_COUNT",
] as const

const CONFIG_BARE_TRUTHY = /^\s*bare\s*=\s*(?:true|yes|on|1)\s*(?:[#;].*)?$/im
const CONFIG_WORKTREE = /^\s*worktree\s*=\s*(.+?)\s*(?:[#;].*)?$/im
const CONFIG_INCLUDE = /^\s*\[include(?:If\b[^\]]*)?\]/im
const GITDIR_LINE = /^gitdir:\s*(.+?)\s*$/m

function hasGitEnvOverride(): boolean {
  for (const key of GIT_ENV_OVERRIDES) {
    if (process.env[key]) return true
  }
  return false
}

function isFile(filePath: string): boolean {
  try {
    return statSync(filePath).isFile()
  } catch {
    return false
  }
}

function isDir(dirPath: string): boolean {
  try {
    return statSync(dirPath).isDirectory()
  } catch {
    return false
  }
}

function readText(filePath: string): string | null {
  try {
    return readFileSync(filePath, "utf8")
  } catch {
    return null
  }
}

function safeRealpath(target: string): string | null {
  try {
    return realpathSync(target)
  } catch {
    return null
  }
}

function looksLikeBareGitDir(dir: string): boolean {
  return isFile(path.join(dir, "HEAD")) && isDir(path.join(dir, "objects")) && isDir(path.join(dir, "refs"))
}

function probeDotGitDirectory(dir: string, realStart: string): GitWorktreeProbe {
  const gitDir = path.join(dir, ".git")
  if (!isFile(path.join(gitDir, "HEAD")) || !isDir(path.join(gitDir, "objects"))) return { kind: "fallback" }
  const config = readText(path.join(gitDir, "config"))
  if (config === null) return { kind: "fallback" }
  if (CONFIG_BARE_TRUTHY.test(config) || CONFIG_WORKTREE.test(config) || CONFIG_INCLUDE.test(config)) {
    return { kind: "fallback" }
  }
  return { kind: "worktree", toplevel: dir, realStart, mainRoot: dir }
}

function probeDotGitFile(dir: string, realStart: string): GitWorktreeProbe {
  const pointer = readText(path.join(dir, ".git"))
  const match = pointer ? GITDIR_LINE.exec(pointer) : null
  if (!match?.[1]) return { kind: "fallback" }
  const gitDir = safeRealpath(path.resolve(dir, match[1]))
  if (!gitDir || !isFile(path.join(gitDir, "HEAD"))) return { kind: "fallback" }

  const commondirText = readText(path.join(gitDir, "commondir"))
  if (commondirText !== null) {
    const trimmed = commondirText.trim()
    if (!trimmed) return { kind: "fallback" }
    const commonDir = safeRealpath(path.resolve(gitDir, trimmed))
    if (!commonDir || !isDir(path.join(commonDir, "objects"))) return { kind: "fallback" }
    const config = readText(path.join(commonDir, "config"))
    if (config === null) return { kind: "fallback" }
    if (CONFIG_BARE_TRUTHY.test(config) || CONFIG_WORKTREE.test(config) || CONFIG_INCLUDE.test(config)) {
      return { kind: "fallback" }
    }
    const mainCandidate = path.basename(commonDir) === ".git" ? path.dirname(commonDir) : null
    const mainRoot = mainCandidate && isDir(mainCandidate) ? mainCandidate : null
    return { kind: "worktree", toplevel: dir, realStart, mainRoot }
  }

  if (!isDir(path.join(gitDir, "objects"))) return { kind: "fallback" }

  const config = readText(path.join(gitDir, "config"))
  if (config === null) return { kind: "fallback" }
  if (CONFIG_BARE_TRUTHY.test(config) || CONFIG_INCLUDE.test(config)) return { kind: "fallback" }
  const wtMatch = CONFIG_WORKTREE.exec(config)
  if (wtMatch?.[1]) {
    const raw = wtMatch[1]
    if (raw.includes('"') || raw.includes("\\")) return { kind: "fallback" }
    if (safeRealpath(path.resolve(gitDir, raw)) !== dir) return { kind: "fallback" }
  }
  return { kind: "worktree", toplevel: dir, realStart, mainRoot: null }
}

export function probeGitWorktree(absPath: string): GitWorktreeProbe {
  if (hasGitEnvOverride()) return { kind: "fallback" }
  let startStat: Stats
  try {
    startStat = statSync(absPath)
  } catch {
    return { kind: "not-git" }
  }
  if (!startStat.isDirectory()) return { kind: "not-git" }
  const realStart = safeRealpath(absPath)
  if (!realStart) return { kind: "fallback" }
  const startDev = startStat.dev

  let dir = realStart
  while (true) {
    if (path.basename(dir) === ".git") return { kind: "fallback" }
    if (dir !== realStart) {
      try {
        if (statSync(dir).dev !== startDev) return { kind: "not-git" }
      } catch {
        return { kind: "fallback" }
      }
    }
    let gitStat: Stats | null = null
    try {
      gitStat = lstatSync(path.join(dir, ".git"))
    } catch {}
    if (gitStat) {
      if (gitStat.isSymbolicLink()) return { kind: "fallback" }
      if (gitStat.isDirectory()) return probeDotGitDirectory(dir, realStart)
      if (gitStat.isFile()) return probeDotGitFile(dir, realStart)
      return { kind: "fallback" }
    }
    if (looksLikeBareGitDir(dir)) return { kind: "fallback" }
    const parent = path.dirname(dir)
    if (parent === dir) return { kind: "not-git" }
    dir = parent
  }
}
