import type { EngineActivityDetail, EngineActivityKind, TaskActivityState } from "../contracts/contracts.ts"

export function reduceActivity(
  previous: TaskActivityState | undefined,
  kind: EngineActivityKind,
  detail?: EngineActivityDetail,
): TaskActivityState {
  switch (kind) {
    case "session-start":
    case "session-end":
    case "turn-interrupted":
      return "idle"
    case "turn-start":
      return "running"
    case "turn-complete":
      return previous === "running" || previous === "permission_needed" || previous === undefined
        ? "turn_complete"
        : previous
    case "turn-failed":
      return detail?.failure === "rate_limit" || detail?.failure === "billing" ? "rate_limited" : "error"
    case "awaiting-input":
      return "permission_needed"
    default:
      return previous ?? "idle"
  }
}

export const DEFAULT_ENGINE_STATE_TTL_MS = 10 * 60 * 1000

export const STICKY_STATES: ReadonlySet<TaskActivityState> = new Set([
  "turn_complete",
  "permission_needed",
  "error",
  "rate_limited",
  "dead",
])

export function resolveEngineStateTtlMs(): number {
  const raw = process.env.ROVE_ENGINE_STATE_TTL_MS
  if (raw === undefined) return DEFAULT_ENGINE_STATE_TTL_MS
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_ENGINE_STATE_TTL_MS
}

export type ActivityLiveness =
  | { readonly unknown: true; readonly mtimeMs?: never; readonly completedAt?: never; readonly toolOpen?: never }
  | {
      readonly unknown?: false
      readonly mtimeMs?: number
      readonly completedAt?: number
      readonly toolOpen?: boolean
    }

export function activityStillWorking(
  live: ActivityLiveness | undefined,
  at: number,
  now: number,
  staleMs: number,
): boolean {
  if (!live) return false
  if (live.unknown) return true
  if (live.completedAt !== undefined && live.completedAt >= at) return false
  if (live.toolOpen) return true
  return live.mtimeMs !== undefined && live.mtimeMs > now - staleMs
}

export type ActivityLivenessProbe = (
  taskId: string,
  vendor?: string,
  transcriptPath?: string,
) => Promise<ActivityLiveness | undefined>

export interface EngineSessionInfo {
  readonly id: string
  readonly transcriptPath?: string
}
