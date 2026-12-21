import { protocolEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { taskSessionId } from "@sma1lboy/rove-core/engine/history/task-transcript.ts"
import type { TranscriptOrigin } from "@sma1lboy/rove-core/engine/history/task-transcript.ts"
import { pickUnclaimedSessionId } from "@sma1lboy/rove-core/engine/session/session-identity.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"

async function sessionIds(vendor: VendorId | undefined, worktree: string): Promise<readonly string[]> {
  if (!worktree) return []
  try {
    return await protocolEntry(vendor).history.listSessionIdsForWorktree(worktree)
  } catch {
    return []
  }
}

export async function engineSessionExists(
  vendor: VendorId | undefined,
  worktree: string,
  sessionId: string,
): Promise<boolean> {
  if (!sessionId) return false
  const reader = protocolEntry(vendor).history
  if (reader.matchSession) return !!(await reader.transcriptPath(sessionId, worktree).catch(() => null))
  return (await sessionIds(vendor, worktree)).includes(sessionId)
}

export async function discoverSessionId(
  vendor: VendorId | undefined,
  worktree: string,
  claimed: ReadonlySet<string>,
  origin?: TranscriptOrigin,
  tabId?: string,
  staleId?: string | null,
): Promise<string | null> {
  const reader = protocolEntry(vendor).history
  if (reader.matchSession) {
    const lookup = staleId ? { ...origin, staleSessionId: staleId } : origin
    const id = await taskSessionId(reader, worktree, lookup, tabId).catch(() => null)
    return id && !claimed.has(id) ? id : null
  }
  return pickUnclaimedSessionId(await sessionIds(vendor, worktree), claimed)
}
