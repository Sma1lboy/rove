export type WorktreeVerdict = "active" | "merged" | "stale" | "fresh"

export type WorktreeVerdictReason = "dirty" | "prOpen" | "prMerged" | "inMain" | "prClosed" | "idle" | "fresh"

export type PrState = "open" | "merged" | "closed"

export interface WorktreeStaleSignals {
  readonly dirty: boolean
  readonly prState: PrState | null
  readonly aheadOfDefault: number | null
  readonly lastActivityMs: number
}

export const STALE_AGE_DAYS = 14

export interface WorktreeJudgement {
  readonly verdict: WorktreeVerdict
  readonly reason: WorktreeVerdictReason
}

export function judgeWorktree(signals: WorktreeStaleSignals, nowMs: number): WorktreeJudgement {
  if (signals.dirty) return { verdict: "active", reason: "dirty" }
  if (signals.prState === "open") return { verdict: "active", reason: "prOpen" }
  if (signals.prState === "merged") return { verdict: "merged", reason: "prMerged" }
  if (signals.aheadOfDefault === 0) return { verdict: "merged", reason: "inMain" }
  if (signals.prState === "closed") return { verdict: "stale", reason: "prClosed" }
  if (signals.lastActivityMs > 0 && nowMs - signals.lastActivityMs > STALE_AGE_DAYS * 24 * 60 * 60 * 1000) {
    return { verdict: "stale", reason: "idle" }
  }
  return { verdict: "fresh", reason: "fresh" }
}

export function parseGhPrList(stdout: string): ReadonlyMap<string, PrState> | null {
  let entries: unknown
  try {
    entries = JSON.parse(stdout)
  } catch {
    return null
  }
  if (!Array.isArray(entries)) return null
  const rank: Record<PrState, number> = { open: 3, merged: 2, closed: 1 }
  const map = new Map<string, PrState>()
  for (const entry of entries) {
    const branch = (entry as { headRefName?: unknown })?.headRefName
    const rawState = (entry as { state?: unknown })?.state
    if (typeof branch !== "string" || typeof rawState !== "string") continue
    const state = rawState.toLowerCase()
    if (state !== "open" && state !== "merged" && state !== "closed") continue
    const cur = map.get(branch)
    if (!cur || rank[state] > rank[cur]) map.set(branch, state)
  }
  return map
}
