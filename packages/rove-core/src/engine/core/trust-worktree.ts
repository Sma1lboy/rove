import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { logClient } from "@sma1lboy/rove-daemon/client/client-log.ts"
import { protocolSpec } from "./engine-presets.ts"

export function trustEngineWorktree(vendor: VendorId | undefined, worktreePath: string): void {
  try {
    protocolSpec(vendor).trustWorktree?.(worktreePath)
  } catch (err) {
    const why = err instanceof SyntaxError ? "its config is not valid" : errorMessage(err)
    logClient("trust", `${vendor ?? "the engine"} may ask before it works in ${worktreePath}: ${why}`)
  }
}
