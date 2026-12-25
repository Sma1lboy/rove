const FIRST_GAP_MS = 160
const MIN_GAP_MS = 60
const MAX_GAP_MS = 320
const MIN_CPS = 40

export interface Pace {
  readonly at: number
  readonly gap: number
  readonly cps: number
}

export function nextPace(before: Pace | null, hidden: number, now: number): Pace {
  const since = before ? Math.min(MAX_GAP_MS, Math.max(MIN_GAP_MS, now - before.at)) : FIRST_GAP_MS
  const gap = before ? (before.gap + since) / 2 : since
  return { at: now, gap, cps: Math.max(MIN_CPS, (hidden * 1000) / gap) }
}
