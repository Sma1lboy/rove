import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { type PsSnapshot, engineProcessIn, foregroundEngineIn, parsePsSnapshot, psSnapshot } from "./foreground.ts"

export type EnginePresence =
  | { readonly kind: "engine"; readonly vendor: VendorId | null }
  | { readonly kind: "none" | "unknown" }

export async function enginePresence(
  pid: number | null | undefined,
  extraLaunch?: string | readonly string[],
  snapshot: PsSnapshot = psSnapshot,
): Promise<EnginePresence> {
  if (!pid) return { kind: "none" }
  try {
    const rows = parsePsSnapshot(await snapshot([pid]))
    const engine = foregroundEngineIn(rows, pid)
    if (engine) return { kind: "engine", vendor: engine.vendor }
    return engineProcessIn(rows, pid, extraLaunch) ? { kind: "engine", vendor: null } : { kind: "none" }
  } catch {
    return { kind: "unknown" }
  }
}
