import { readFileSync } from "node:fs"
import { join } from "node:path"
import { readOnlyGitProcessEnv } from "@sma1lboy/rove-core/lib/node/process/git-env.ts"
import { spawnCapture } from "@sma1lboy/rove-core/lib/node/process/poll-scheduling.ts"
import {
  DEFAULT_BASE_REF_CANDIDATES,
  type GitDirs,
  readHeadSha,
  readRefSha,
  resolveGitDirs,
} from "@sma1lboy/rove-daemon/daemon/worktree/worktree-probe.ts"

export const BASE_REF_TTL_MS = 5 * 60_000

interface Entry {
  readonly ref: string | null
  readonly at: number
  readonly fingerprint: string | null
}

const cache = new Map<string, Entry>()

export function resetBaseRefCache(): void {
  cache.clear()
}

async function git(worktreePath: string, args: readonly string[], signal: AbortSignal) {
  return await spawnCapture("git", [...args], { cwd: worktreePath, env: readOnlyGitProcessEnv(), signal })
}

async function refExists(worktreePath: string, ref: string, signal: AbortSignal): Promise<boolean> {
  return (await git(worktreePath, ["rev-parse", "--verify", "--quiet", ref], signal)).status === 0
}

async function sharesHistory(worktreePath: string, ref: string, signal: AbortSignal): Promise<boolean> {
  return (await git(worktreePath, ["merge-base", ref, "HEAD"], signal)).status === 0
}

async function baseCheckoutBranchFromGit(worktreePath: string, signal: AbortSignal): Promise<string | null> {
  const out = await git(worktreePath, ["worktree", "list", "--porcelain"], signal)
  if (out.status !== 0) return null
  const first = out.stdout.split("\n\n", 1)[0] ?? ""
  const line = first.split("\n").find((l) => l.startsWith("branch "))
  const branch = line
    ?.slice("branch ".length)
    .trim()
    .replace(/^refs\/heads\//, "")
  return branch || null
}

function readRefSymbolic(dirs: GitDirs, ref: string): string | null {
  for (const dir of [dirs.gitDir, dirs.commonDir]) {
    try {
      const raw = readFileSync(join(dir, ref), "utf8").trim()
      const target = raw.match(/^ref:\s*(.+)$/)?.[1]?.trim()
      if (target) return target
    } catch {}
  }
  return null
}

interface Ladder {
  readonly names: string[]
  readonly fingerprint: string | null
}

function ladderFromFiles(worktreePath: string): Ladder | undefined {
  const dirs = resolveGitDirs(worktreePath)
  if (!dirs) return undefined
  const originHead = readRefSymbolic(dirs, "refs/remotes/origin/HEAD")?.replace(/^refs\/remotes\//, "")
  const baseCheckout = readRefSymbolic({ gitDir: dirs.commonDir, commonDir: dirs.commonDir }, "HEAD")?.replace(
    /^refs\/heads\//,
    "",
  )
  const names: string[] = []
  const head = readHeadSha(dirs)
  const parts: string[] = [`HEAD=${head}`]
  for (const guess of [
    ...(originHead ? [originHead] : []),
    ...DEFAULT_BASE_REF_CANDIDATES,
    ...(baseCheckout ? [baseCheckout] : []),
  ]) {
    if (names.includes(guess)) continue
    const sha = readRefSha(dirs, guess)
    if (sha === null) continue
    names.push(guess)
    parts.push(`${guess}=${sha}`)
  }
  return { names, fingerprint: head === null ? null : parts.join(",") }
}

async function ladderFromGit(worktreePath: string, signal: AbortSignal): Promise<Ladder> {
  const head = await git(worktreePath, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"], signal)
  const originHead = head.status === 0 ? head.stdout.trim() : ""
  const baseCheckout = await baseCheckoutBranchFromGit(worktreePath, signal)
  const names: string[] = []
  const candidates = [
    ...(originHead ? [originHead] : []),
    ...DEFAULT_BASE_REF_CANDIDATES,
    ...(baseCheckout ? [baseCheckout] : []),
  ]
  for (const guess of candidates) {
    if (names.includes(guess)) continue
    if (await refExists(worktreePath, guess, signal)) names.push(guess)
  }
  return { names, fingerprint: null }
}

export async function resolveBaseRefCached(
  worktreePath: string,
  recordedBaseRef: string | undefined,
  signal: AbortSignal,
  now: number = Date.now(),
): Promise<string | null> {
  if (recordedBaseRef) {
    const dirs = resolveGitDirs(worktreePath)
    if (dirs && readRefSha(dirs, recordedBaseRef) !== null) return recordedBaseRef
    if (await refExists(worktreePath, recordedBaseRef, signal)) return recordedBaseRef
  }
  const hit = cache.get(worktreePath)
  if (hit && now - hit.at < BASE_REF_TTL_MS) return hit.ref
  const ladder = ladderFromFiles(worktreePath) ?? (await ladderFromGit(worktreePath, signal))
  if (hit && ladder.fingerprint !== null && hit.fingerprint === ladder.fingerprint) {
    cache.set(worktreePath, { ...hit, at: now })
    return hit.ref
  }
  let ref: string | null = null
  for (const candidate of ladder.names) {
    if (await sharesHistory(worktreePath, candidate, signal)) {
      ref = candidate
      break
    }
  }
  cache.set(worktreePath, { ref, at: now, fingerprint: ladder.fingerprint })
  return ref
}
