import { type StateSnapshot, loadStateFile, patchStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { CURRENT_VERSION, compareSemver } from "@sma1lboy/rove-core/version.ts"
import { LAST_RUN_VERSION_KEY } from "../reset-gate.ts"

export const WHATS_NEW_SEEN_KEY = "app.whatsNewSeenVersion"

export function whatsNewFromVersion(state: StateSnapshot, current: string = CURRENT_VERSION): string | null {
  const stamped = state[WHATS_NEW_SEEN_KEY] ?? state[LAST_RUN_VERSION_KEY]
  if (typeof stamped !== "string" || stamped.length === 0) return null
  return compareSemver(current, stamped) > 0 ? stamped : null
}

export function takeWhatsNew(): string | null {
  const from = whatsNewFromVersion(loadStateFile())
  try {
    patchStateFile({ [WHATS_NEW_SEEN_KEY]: CURRENT_VERSION })
  } catch {}
  return from
}
