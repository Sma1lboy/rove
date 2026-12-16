import type { EngineActivityDetail, TaskActivityState } from "../contracts/contracts.ts"
import type { EffectiveActivity } from "./activity-arbitrate.ts"
import type { EngineSessionInfo } from "./activity-reduce.ts"
import { activityPriority } from "./status-priority.ts"

export interface RollupCandidate {
  readonly state: TaskActivityState
  readonly at: number
  readonly detail?: EngineActivityDetail
  readonly vendor?: string
  readonly session?: EngineSessionInfo
  readonly lapse?: unknown
}

export function deriveTaskActivity(candidates: Iterable<RollupCandidate>): RollupCandidate | undefined {
  let best: RollupCandidate | undefined
  let bestRank = Number.POSITIVE_INFINITY
  for (const candidate of candidates) {
    const rank = activityPriority(candidate.state)
    if (rank < bestRank || (rank === bestRank && best !== undefined && candidate.at > best.at)) {
      best = candidate
      bestRank = rank
    }
  }
  return best
}

export interface RollupTabEntry {
  readonly effective: EffectiveActivity
  readonly hook?: { readonly lapse?: unknown }
}

export function rollupCandidates(
  tabless: RollupCandidate | undefined,
  tabs: ReadonlyMap<string, RollupTabEntry> | undefined,
): RollupCandidate[] {
  const out: RollupCandidate[] = []
  if (tabless) out.push(tabless)
  if (tabs) {
    for (const entry of tabs.values()) {
      out.push({
        ...entry.effective,
        ...(entry.effective.source === "hook" && entry.hook?.lapse ? { lapse: entry.hook.lapse } : {}),
      })
    }
  }
  return out
}
