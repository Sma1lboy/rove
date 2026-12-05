import { execFile, spawnSync } from "node:child_process"
import { existsSync, realpathSync } from "node:fs"
import { promisify } from "node:util"
import { pathIdentity, samePath } from "@sma1lboy/rove-daemon/path-identity"
import { kvStatePath } from "../env.ts"
import { recordSpawn } from "../lib/spawn-profile.ts"
import { probeGitWorktree } from "./git-root-fs.ts"
import { type ProjectIntent, type ProjectRejection, projectRejection } from "./project-eligibility.ts"
import { isRemoteRepoKey, readRemoteRepos } from "./remote-repos.ts"
import { type StateSnapshot, loadStateFile, patchStateFile, readSavedRepos, updateStateFile } from "./store.ts"

const run = promisify(execFile)

export {
  addRemoteRepo,
  getRemoteRepoConfig,
  getRemoteRepos,
  isRemoteProjectsEnabled,
  isRemoteRepoKey,
  remoteRepoKey,
} from "./remote-repos.ts"
export type { RemoteAuthConfig, RemoteRepoConfig } from "./remote-repos.ts"

export function resolveRepoRoot(absPath: string): string {
  if (isRemoteRepoKey(absPath)) return absPath
  const probe = probeGitWorktree(absPath)
  if (probe.kind === "not-git") return absPath
  if (probe.kind === "worktree") return probe.realStart === probe.toplevel ? absPath : probe.toplevel
  recordSpawn("repos.resolveRepoRoot", ["git", "rev-parse", "--show-toplevel"], absPath)
  const r = spawnSync("git", ["rev-parse", "--show-toplevel"], {
    cwd: absPath,
    encoding: "utf8",
    shell: false,
  })
  if (r.status !== 0) return absPath
  const top = (r.stdout ?? "").trim()
  if (!top) return absPath
  try {
    if (realpathSync(absPath) === realpathSync(top)) return absPath
  } catch {}
  return top
}

export function isGitRepo(absPath: string): boolean {
  if (isRemoteRepoKey(absPath)) return false
  const probe = probeGitWorktree(absPath)
  if (probe.kind === "not-git") return false
  if (probe.kind === "worktree") return true
  recordSpawn("repos.isGitRepo", ["git", "rev-parse", "--is-inside-work-tree"], absPath)
  const r = spawnSync("git", ["rev-parse", "--is-inside-work-tree"], {
    cwd: absPath,
    encoding: "utf8",
    shell: false,
  })
  return r.status === 0 && (r.stdout ?? "").trim() === "true"
}

export function isValidBranchName(branch: string): boolean {
  const r = spawnSync("git", ["check-ref-format", "--branch", branch], { encoding: "utf8", shell: false })
  return r.status === 0
}

export function resolveMainRepoRoot(absPath: string): string {
  if (isRemoteRepoKey(absPath)) return absPath
  const probe = probeGitWorktree(absPath)
  if (probe.kind === "not-git") return absPath
  if (probe.kind === "worktree" && probe.mainRoot !== null) return probe.mainRoot
  recordSpawn("repos.resolveMainRepoRoot", ["git", "worktree", "list", "--porcelain"], absPath)
  const r = spawnSync("git", ["worktree", "list", "--porcelain"], {
    cwd: absPath,
    encoding: "utf8",
    shell: false,
  })
  if (r.status !== 0) return resolveRepoRoot(absPath)
  const first = (r.stdout ?? "")
    .split(/\r?\n/)
    .find((line) => line.startsWith("worktree "))
    ?.slice("worktree ".length)
    .trim()
  return first || resolveRepoRoot(absPath)
}

export async function inspectRepo(absPath: string): Promise<{ readonly root: string; readonly usable: boolean }> {
  if (isRemoteRepoKey(absPath)) return { root: absPath, usable: true }
  const probe = probeGitWorktree(absPath)
  if (probe.kind === "not-git") return { root: absPath, usable: false }
  if (probe.kind === "worktree" && probe.mainRoot !== null) return { root: probe.mainRoot, usable: true }
  recordSpawn("repos.inspectRepo", ["git", "worktree", "list", "--porcelain"], absPath)
  let stdout = ""
  let ok = true
  try {
    stdout = (await run("git", ["worktree", "list", "--porcelain"], { cwd: absPath, encoding: "utf8" })).stdout
  } catch {
    ok = false
  }
  const first = stdout
    .split(/\r?\n/)
    .find((line) => line.startsWith("worktree "))
    ?.slice("worktree ".length)
    .trim()
  const usable = ok && !/^bare$/m.test(stdout)
  return { root: (usable && first) || absPath, usable }
}

export function statePath(): string {
  return kvStatePath()
}

export function storedRepos(): readonly string[] {
  return readSavedRepos(loadStateFile())
}

export function getSavedRepos(): readonly string[] {
  return storedRepos().filter((repo) => isRemoteRepoKey(repo) || existsSync(repo))
}

export function getPersistedString(key: string): string | undefined {
  const value = loadStateFile()[key]
  return typeof value === "string" ? value : undefined
}

export function getPersistedValue(key: string): unknown {
  return loadStateFile()[key]
}

export function setPersistedString(key: string, value: string): void {
  patchStateFile({ [key]: value })
}

export function getCustomEngineIds(): readonly string[] {
  const raw = loadStateFile().customEngineIds
  if (!Array.isArray(raw)) return []
  return raw.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
}

export function getDisabledEngineIds(): readonly string[] {
  const raw = loadStateFile().disabledEngineIds
  if (!Array.isArray(raw)) return []
  return raw.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
}

export function getEngineOrder(): readonly string[] {
  const raw = loadStateFile().engineOrder
  if (!Array.isArray(raw)) return []
  return raw.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
}

export function inEngineOrder<T>(items: readonly T[], order: readonly string[], idOf: (item: T) => string): T[] {
  const rank = (item: T) => {
    const at = order.indexOf(idOf(item))
    return at < 0 ? order.length : at
  }
  return [...items].sort((a, b) => rank(a) - rank(b))
}

export type AddResult = {
  added: boolean
  path: string
  total: number
  rejected?: ProjectRejection
}

export interface AddSavedRepoOpts {
  readonly intent?: ProjectIntent
  readonly skipGate?: boolean
}

export function addSavedRepo(absPath: string, opts: AddSavedRepoOpts = {}): AddResult {
  const normalized = resolveMainRepoRoot(absPath)
  const rejected = opts.skipGate ? null : projectRejection(normalized, isGitRepo, opts.intent ?? "explicit")
  if (rejected) return { added: false, path: normalized, total: storedRepos().length, rejected }
  let result: AddResult = { added: false, path: normalized, total: 0 }
  updateStateFile((state) => {
    const cur = readSavedRepos(state)
    if (cur.some((repo) => samePath(repo, normalized))) {
      result = { added: false, path: normalized, total: cur.length }
      return false
    }
    state.savedRepos = [...cur, normalized]
    result = { added: true, path: normalized, total: cur.length + 1 }
    return undefined
  })
  return result
}

export function backfillSavedReposFromProjects(mainRepos: readonly string[]): readonly string[] {
  const added: string[] = []
  for (const repo of mainRepos) {
    if (addSavedRepo(repo, { intent: "explicit" }).added) added.push(repo)
  }
  return added
}

export function normalizeSavedRepos(): void {
  const cur = storedRepos()
  const seen = new Set<string>()
  const next: string[] = []
  let changed = false
  for (const p of cur) {
    const top = resolveMainRepoRoot(p)
    if (top !== p) changed = true
    if (seen.has(pathIdentity(top))) {
      changed = true
      continue
    }
    seen.add(pathIdentity(top))
    next.push(top)
  }
  if (!changed) return
  patchStateFile({ savedRepos: next })
}

export interface RepoInitOverride {
  readonly initScript?: string
  readonly initPrompt?: string
}

function readRepoConfigs(state: StateSnapshot): Record<string, RepoInitOverride> {
  const raw = state.repoConfigs
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {}
  return raw as Record<string, RepoInitOverride>
}

function samePathResolved(left: string, right: string): boolean {
  if (samePath(left, right)) return true
  try {
    return realpathSync(left) === realpathSync(right)
  } catch {
    return false
  }
}

function coerceOverride(entry: unknown): RepoInitOverride {
  if (!entry || typeof entry !== "object") return {}
  const e = entry as Record<string, unknown>
  return {
    initScript: typeof e.initScript === "string" && e.initScript.length > 0 ? e.initScript : undefined,
    initPrompt: typeof e.initPrompt === "string" && e.initPrompt.length > 0 ? e.initPrompt : undefined,
  }
}

export function getRepoInitOverride(repoRoot: string): RepoInitOverride {
  const configs = readRepoConfigs(loadStateFile())
  const keys = Object.keys(configs)
  if (keys.length === 0) return {}
  const direct = keys.find((key) => samePathResolved(key, repoRoot))
  if (direct) return coerceOverride(configs[direct])
  const normalized = resolveRepoRoot(repoRoot)
  const key = keys.find((key) => samePathResolved(key, normalized)) ?? normalized
  return coerceOverride(configs[key])
}

export function setRepoInitOverride(repoRoot: string, patch: RepoInitOverride): RepoInitOverride {
  const resolved = resolveRepoRoot(repoRoot)
  let next: RepoInitOverride = {}
  updateStateFile((state) => {
    const configs = { ...readRepoConfigs(state) }
    const normalized = Object.keys(configs).find((key) => samePathResolved(key, resolved)) ?? resolved
    const cur = coerceOverride(configs[normalized])
    const nextScript = patch.initScript === undefined ? cur.initScript : patch.initScript || undefined
    const nextPrompt = patch.initPrompt === undefined ? cur.initPrompt : patch.initPrompt || undefined
    next = {
      ...(nextScript ? { initScript: nextScript } : {}),
      ...(nextPrompt ? { initPrompt: nextPrompt } : {}),
    }
    if (!next.initScript && !next.initPrompt) {
      const { [normalized]: _dropped, ...rest } = configs
      state.repoConfigs = rest
    } else {
      configs[normalized] = next
      state.repoConfigs = configs
    }
    return undefined
  })
  return next
}

export type RemoveResult = { removed: boolean; path: string; total: number }

export function removeSavedRepo(absPath: string): RemoveResult {
  let result: RemoveResult = { removed: false, path: absPath, total: 0 }
  updateStateFile((state) => {
    const cur = readSavedRepos(state)
    if (!cur.some((repo) => samePath(repo, absPath))) {
      result = { removed: false, path: absPath, total: cur.length }
      return false
    }
    const remaining = cur.filter((p) => !samePath(p, absPath))
    state.savedRepos = remaining
    if (isRemoteRepoKey(absPath)) {
      const remotes = readRemoteRepos(state)
      if (absPath in remotes) {
        const next = { ...remotes }
        delete next[absPath]
        state.remoteRepos = next
      }
    }
    result = { removed: true, path: absPath, total: remaining.length }
    return undefined
  })
  return result
}
