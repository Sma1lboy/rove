import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { type EngineHookAdapter, type EngineSessionRef, NoopHookAdapter } from "./hook-adapter-base.ts"
import { engineEntry, identifiableEngineIds } from "./registry.ts"

export { type EngineHookAdapter, type EngineSessionRef, NoopHookAdapter }

export function createEngineHookAdapter(vendor: VendorId): EngineHookAdapter {
  return engineEntry(vendor).createHookAdapter()
}

export function activityHookAdapters(): readonly EngineHookAdapter[] {
  return identifiableEngineIds()
    .map((vendor) => createEngineHookAdapter(vendor))
    .filter((adapter) => adapter.supportsHooks())
}
