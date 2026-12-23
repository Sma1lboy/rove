import { runWorktreeGit } from "@sma1lboy/rove-core/worktree/content.ts"
import { DEFAULT_BASE_REF_CANDIDATES } from "@sma1lboy/rove-daemon/daemon/worktree/worktree-probe.ts"
import { parseAheadBehind } from "@sma1lboy/rove-daemon/daemon/worktree/worktree-status-runner.ts"

export interface BranchSignals {
  readonly baseRef: string | null
  readonly ahead: number | null
  readonly behind: number | null
  readonly diff: { files: number; insertions: number; deletions: number } | null
}

const NONE: BranchSignals = { baseRef: null, ahead: null, behind: null, diff: null }

async function git(cwd: string, args: readonly string[]): Promise<string | null> {
  const { status, stdout } = await runWorktreeGit(cwd, args)
  return status === 0 ? stdout.trim() : null
}

async function sharesHistory(worktreePath: string, ref: string): Promise<boolean> {
  return (await git(worktreePath, ["merge-base", ref, "HEAD"])) !== null
}

async function baseCheckoutBranch(worktreePath: string): Promise<string | null> {
  const out = await git(worktreePath, ["worktree", "list", "--porcelain"])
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

export async function resolveBaseRef(worktreePath: string): Promise<string | null> {
  const head = await git(worktreePath, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"])
  for (const guess of [...(head ? [head] : []), ...DEFAULT_BASE_REF_CANDIDATES]) {
    if (await sharesHistory(worktreePath, guess)) return guess
  }
  const base = await baseCheckoutBranch(worktreePath)
  return base && (await sharesHistory(worktreePath, base)) ? base : null
}

async function resolveMeasureBase(worktreePath: string, recordedBaseRef?: string): Promise<string | null> {
  if (recordedBaseRef && (await git(worktreePath, ["rev-parse", "--verify", "--quiet", recordedBaseRef])) !== null) {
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

export async function readBranchSignals(worktreePath: string, recordedBaseRef?: string): Promise<BranchSignals> {
  if (!worktreePath) return NONE
  const baseRef = await resolveMeasureBase(worktreePath, recordedBaseRef)
  if (!baseRef) return NONE
  const counts = await git(worktreePath, ["rev-list", "--left-right", "--count", `${baseRef}...HEAD`])
  const { ahead, behind } = parseAheadBehind(counts) ?? NONE
  const statOut = await git(worktreePath, ["diff", "--shortstat", `${baseRef}...HEAD`])
  const diff = statOut === null ? null : parseShortstat(statOut)
  return { baseRef, ahead, behind, diff }
}
