import { spawnSync } from "node:child_process"
import { readOnlyGitProcessEnv } from "@sma1lboy/rove-core/lib/node/process/git-env.ts"
import { DEFAULT_BASE_REF_CANDIDATES } from "@sma1lboy/rove-daemon/daemon/worktree/worktree-probe.ts"

export interface BranchSignals {
  readonly baseRef: string | null
  readonly ahead: number | null
  readonly behind: number | null
  readonly diff: { files: number; insertions: number; deletions: number } | null
}

const NONE: BranchSignals = { baseRef: null, ahead: null, behind: null, diff: null }

function git(cwd: string, args: readonly string[]): string | null {
  try {
    const out = spawnSync("git", [...args], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: readOnlyGitProcessEnv(),
    })
    return out.status === 0 ? out.stdout.trim() : null
  } catch {
    return null
  }
}

function sharesHistory(worktreePath: string, ref: string): boolean {
  return git(worktreePath, ["merge-base", ref, "HEAD"]) !== null
}

function baseCheckoutBranch(worktreePath: string): string | null {
  const out = git(worktreePath, ["worktree", "list", "--porcelain"])
  if (!out) return null
  const first = out.split("\n\n", 1)[0] ?? ""
  const line = first.split("\n").find((l) => l.startsWith("branch "))
  if (!line) return null
  const branch = line
    .slice("branch ".length)
    .trim()
    .replace(/^refs\/heads\//, "")
  return branch || null
}

export function resolveBaseRef(worktreePath: string): string | null {
  const head = git(worktreePath, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"])
  for (const guess of [...(head ? [head] : []), ...DEFAULT_BASE_REF_CANDIDATES]) {
    if (git(worktreePath, ["rev-parse", "--verify", "--quiet", guess]) === null) continue
    if (sharesHistory(worktreePath, guess)) return guess
  }
  const base = baseCheckoutBranch(worktreePath)
  return base && sharesHistory(worktreePath, base) ? base : null
}

function resolveMeasureBase(worktreePath: string, recordedBaseRef?: string): string | null {
  if (recordedBaseRef && git(worktreePath, ["rev-parse", "--verify", "--quiet", recordedBaseRef]) !== null) {
    return recordedBaseRef
  }
  return resolveBaseRef(worktreePath)
}

export function parseShortstat(text: string): { files: number; insertions: number; deletions: number } {
  const num = (re: RegExp): number => {
    const m = text.match(re)
    return m ? Number.parseInt(m[1] ?? "0", 10) : 0
  }
  return {
    files: num(/(\d+) files? changed/),
    insertions: num(/(\d+) insertions?\(\+\)/),
    deletions: num(/(\d+) deletions?\(-\)/),
  }
}

export function readBranchSignals(worktreePath: string, recordedBaseRef?: string): BranchSignals {
  if (!worktreePath) return NONE
  const baseRef = resolveMeasureBase(worktreePath, recordedBaseRef)
  if (!baseRef) return NONE
  const count = (range: string): number | null => {
    const out = git(worktreePath, ["rev-list", "--count", range])
    if (out === null) return null
    const n = Number.parseInt(out, 10)
    return Number.isNaN(n) ? null : n
  }
  const ahead = count(`${baseRef}..HEAD`)
  const behind = count(`HEAD..${baseRef}`)
  const statOut = git(worktreePath, ["diff", "--shortstat", `${baseRef}...HEAD`])
  const diff = statOut === null ? null : parseShortstat(statOut)
  return { baseRef, ahead, behind, diff }
}
