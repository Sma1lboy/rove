import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { protocolSpec } from "./engine-presets.ts"

export function trustEngineWorktree(vendor: VendorId | undefined, worktreePath: string): void {
  try {
    protocolSpec(vendor).trustWorktree?.(worktreePath)
  } catch {}
}
