import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { protocolEntry } from "./engine-presets.ts"

export function trustEngineWorktree(vendor: VendorId | undefined, worktreePath: string): void {
  try {
    protocolEntry(vendor).trustWorktree?.(worktreePath)
  } catch {}
}
