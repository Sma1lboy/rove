/** A status filter over the session list, set by a theme package's top bar or rail header. Off (null) unless one sets it. */

import type { SlotStatusFilter } from "@sma1lboy/rove-core/theme/package/index.ts"
import type { TaskRow } from "rove-bridge/protocol"
import { createStore, useStore } from "./store.ts"

export const railStatusFilter = createStore<string | null>(null)

/** A session is in its list group, and also in `attention` when it stopped on an error and `merged` when its PR is. */
export function inStatusBucket(task: TaskRow, bucket: string): boolean {
  if (bucket === "attention") return task.rowStatus?.kind === "attention"
  if (bucket === "merged") return task.pr?.lifecycle === "merged"
  return task.group === bucket
}

export function useStatusFilter(tasks: readonly TaskRow[]): SlotStatusFilter {
  const filter = useStore(railStatusFilter)
  const counts: Record<string, number> = { attention: 0, merged: 0 }
  for (const task of tasks) {
    counts[task.group] = (counts[task.group] ?? 0) + 1
    for (const bucket of ["attention", "merged"])
      if (inStatusBucket(task, bucket)) counts[bucket] = (counts[bucket] ?? 0) + 1
  }
  return { counts, filter, onFilter: (bucket) => railStatusFilter.set(bucket) }
}
