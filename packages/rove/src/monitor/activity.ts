import { protocolEntry } from "@sma1lboy/rove-core/engine/engine-presets.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/task.ts"

export async function latestTranscriptMtime(vendor: VendorId, worktree: string): Promise<number> {
  if (!worktree) return 0
  return protocolEntry(vendor).history.latestTranscriptMtimeForWorktree(worktree)
}
