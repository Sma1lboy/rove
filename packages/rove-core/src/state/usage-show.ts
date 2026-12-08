export const USAGE_SHOW_KEY = "usage.show"
export const USAGE_MASK_NAMES_KEY = "usage.maskNames"

export type UsageShow = "used" | "left"

export const USAGE_SHOWS: readonly UsageShow[] = ["used", "left"]

export const DEFAULT_USAGE_SHOW: UsageShow = "used"

export function normalizeUsageShow(raw: unknown): UsageShow {
  return raw === "left" ? "left" : DEFAULT_USAGE_SHOW
}

export function shownPercent(usedPercent: number, show: UsageShow): number {
  return show === "left" ? 100 - Math.min(100, Math.max(0, usedPercent)) : usedPercent
}
