export const SKIP_REASONS = [
  "task-missing",
  "awaiting-owner",
  "report-missing",
  "quota",
  "engine-error",
  "engine-dead",
  "awaiting-permission",
  "busy",
] as const

export type SkipReason = (typeof SKIP_REASONS)[number]

export type SkipVerdict = {
  readonly run: false
  readonly reason: SkipReason
  readonly detail?: string
  readonly until?: string
  readonly gateIds?: readonly string[]
}

export type RunnabilityVerdict = { readonly run: true } | SkipVerdict

export const SHOULD_RUN_SKIP_EXIT_CODE = 3

export function parseSkipVerdict(value: unknown): SkipVerdict | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  const raw = value as Partial<SkipVerdict>
  if (raw.run !== false || !(SKIP_REASONS as readonly unknown[]).includes(raw.reason)) return undefined
  const text = (v: unknown): string | undefined => (typeof v === "string" && v.length > 0 ? v : undefined)
  return {
    run: false,
    reason: raw.reason as SkipReason,
    ...(text(raw.detail) ? { detail: raw.detail } : {}),
    ...(text(raw.until) ? { until: raw.until } : {}),
    ...(Array.isArray(raw.gateIds) ? { gateIds: raw.gateIds.filter((g): g is string => typeof g === "string") } : {}),
  }
}
