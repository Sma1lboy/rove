import type { SpaceInfo } from "@sma1lboy/rove-mod-sdk/contract"

export interface Stage {
  readonly shown: number | null
  readonly broken: Readonly<Record<number, readonly string[]>>
}

export function nextVersion(
  { shown, broken }: Stage,
  { version, good }: Pick<SpaceInfo, "version" | "good">,
): number | null {
  if (shown === null && good > 0 && good !== version && !(good in broken)) return good
  return version === 0 || version === shown || version in broken ? null : version
}

export const TYPING_QUIET_MS = 3_000
export const TYPING_MOST_MS = 30_000
export const swapIn = (typedAt: number, since: number, now: number): number =>
  Math.max(0, Math.min(typedAt + TYPING_QUIET_MS, since + TYPING_MOST_MS) - now)
