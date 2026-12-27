import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import {
  type PsSnapshot,
  engineProcessIn,
  engineUnknownIn,
  foregroundEngineIn,
  parsePsSnapshot,
  psSnapshot,
} from "./foreground.ts"

export type EnginePresence =
  | { readonly kind: "engine"; readonly vendor: VendorId | null }
  | { readonly kind: "none" | "unknown" }

export const noEngineMessage = (where: string): string =>
  `not sent: Rove sees no engine running in ${where}. If the engine ended, start the session again. If it is still running, it runs under a name Rove does not know: change the session's launch command, or the script it runs, so the engine starts under its own name, then restart the session`

export const engineNotUpMessage = (where: string): string =>
  `not sent: the session in ${where} is still running its launch command, but no engine has appeared yet. It may be slow to start, or it runs under a name Rove does not know: then change the launch command, or the script it runs, so the engine starts under its own name, and restart the session`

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
    if (engineUnknownIn(rows, pid, extraLaunch)) return { kind: "unknown" }
    return engineProcessIn(rows, pid, extraLaunch) ? { kind: "engine", vendor: null } : { kind: "none" }
  } catch {
    return { kind: "unknown" }
  }
}
