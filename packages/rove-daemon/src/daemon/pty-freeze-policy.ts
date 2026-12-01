export const FREEZE_INTERVAL_MS = 5_000

export const FREEZE_MIN_APPENDED_BYTES = 64 * 1024

export const FREEZE_STALE_MS = 60_000

export interface FreezeGateState {
  readonly totalBytes: number
  readonly frozenTotalBytes?: number
  readonly lastFreezeAtMs: number
}

export function shouldFreeze(session: FreezeGateState, now: number): boolean {
  const appended = session.totalBytes - (session.frozenTotalBytes ?? 0)
  if (appended <= 0) return false
  const since = now - session.lastFreezeAtMs
  if (since < FREEZE_INTERVAL_MS) return false
  return appended >= FREEZE_MIN_APPENDED_BYTES || since >= FREEZE_STALE_MS
}
