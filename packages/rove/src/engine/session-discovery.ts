import { protocolEntry } from "@sma1lboy/rove-core/engine/engine-presets.ts"
import { pickUnclaimedSessionId } from "@sma1lboy/rove-core/engine/session-identity.ts"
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
  return (await sessionIds(vendor, worktree)).includes(sessionId)
}

export async function discoverSessionId(
  vendor: VendorId | undefined,
  worktree: string,
  claimed: ReadonlySet<string>,
): Promise<string | null> {
  return pickUnclaimedSessionId(await sessionIds(vendor, worktree), claimed)
}
