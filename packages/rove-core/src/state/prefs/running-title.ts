export const RUNNING_TITLE_KEY = "appearance.runningTitle"

export const RUNNING_TITLES = ["shimmer", "still"] as const
export type RunningTitle = (typeof RUNNING_TITLES)[number]

export const DEFAULT_RUNNING_TITLE: RunningTitle = "shimmer"

export function normalizeRunningTitle(raw: unknown): RunningTitle {
  return RUNNING_TITLES.includes(raw as RunningTitle) ? (raw as RunningTitle) : DEFAULT_RUNNING_TITLE
}
