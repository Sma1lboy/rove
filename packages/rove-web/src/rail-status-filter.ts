/** A status filter over the session list, set by a theme package's top bar or rail header. Off (null) unless one sets it. */

import type { SlotStatusFilter } from "@sma1lboy/rove-core/theme/package/index.ts"
import type { TaskRow } from "rove-bridge/protocol"
import { RAIL_STATES, type RailState, stateOf } from "./rail-states.ts"
import { createStore, useStore } from "./store.ts"

export const railStatusFilter = createStore<string | null>(null)

const isState = (bucket: string): bucket is RailState => (RAIL_STATES as readonly string[]).includes(bucket)

/**
 * A session is in one state, the one its row's mark reads (`stateOf`), and also in `attention` when it stopped on
 * an error and `merged` when its PR is. Any other name is one of the daemon's list groups, which packages written
 * before the states filter by.
 */
export function inStatusBucket(task: TaskRow, bucket: string): boolean {
  if (bucket === "attention") return task.rowStatus?.kind === "attention"
  if (bucket === "merged") return task.pr?.lifecycle === "merged"
  return isState(bucket) ? stateOf(task) === bucket : task.group === bucket
}

/** Sessions per bucket, as `SlotStatusFilter.counts` documents them. */
export function statusCounts(tasks: readonly TaskRow[]): Record<string, number> {
  const counts: Record<string, number> = { needs: 0, working: 0, ready: 0, idle: 0, attention: 0, merged: 0 }
  for (const task of tasks) {
    counts[stateOf(task)]!++
    if (!isState(task.group)) counts[task.group] = (counts[task.group] ?? 0) + 1
    for (const bucket of ["attention", "merged"]) if (inStatusBucket(task, bucket)) counts[bucket]!++
  }
  return counts
}

export function useStatusFilter(tasks: readonly TaskRow[]): SlotStatusFilter {
  const filter = useStore(railStatusFilter)
  return { counts: statusCounts(tasks), filter, onFilter: (bucket) => railStatusFilter.set(bucket) }
}
