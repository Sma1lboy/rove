import type { PtyOpenResult } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"

export type SessionRecovery = "live" | "relaunched" | "restored" | null

export function sessionRecovery(result: PtyOpenResult): SessionRecovery {
  if (!result.alive) return result.replay.length > 0 ? "restored" : null
  if (result.respawned === true) return "relaunched"
  if (result.created === false) return "live"
  return null
}
