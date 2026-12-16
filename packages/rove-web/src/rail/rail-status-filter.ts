import type { SlotStatusFilter } from "@sma1lboy/rove-core/theme/package/index.ts"
import type { TaskRow } from "rove-bridge/protocol"
import { createStore, useStore } from "../store.ts"
import { RAIL_STATES, type RailState, stateOf } from "./rail-states.ts"

export const railStatusFilter = createStore<string | null>(null)

const isState = (bucket: string): bucket is RailState => (RAIL_STATES as readonly string[]).includes(bucket)

export function inStatusBucket(task: TaskRow, bucket: string): boolean {
  if (bucket === "attention") return task.rowStatus?.kind === "attention"
  if (bucket === "merged") return task.pr?.lifecycle === "merged"
  return isState(bucket) ? stateOf(task) === bucket : task.group === bucket
}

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
