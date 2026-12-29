export const ENGINE_ACTIVITY_KINDS = [
  "session-start",
  "turn-start",
  "turn-complete",
  "turn-failed",
  "turn-interrupted",
  "awaiting-input",
  "session-end",
  "tool-pre",
  "tool-post",
  "tool-failed",
  "pre-compact",
  "post-compact",
  "subagent-start",
  "subagent-stop",
] as const
export const NESTED_ENGINE_ENV_RESET = " CODEX_THREAD_ID= CLAUDECODE="

export type EngineActivityKind = (typeof ENGINE_ACTIVITY_KINDS)[number]

export function isEngineActivityKind(v: string): v is EngineActivityKind {
  return (ENGINE_ACTIVITY_KINDS as readonly string[]).includes(v)
}

export const ACTIVITY_STATE_KINDS = [
  "session-start",
  "turn-start",
  "turn-complete",
  "turn-failed",
  "turn-interrupted",
  "awaiting-input",
  "session-end",
] as const satisfies readonly EngineActivityKind[]

export function affectsActivityState(kind: string): boolean {
  return (ACTIVITY_STATE_KINDS as readonly string[]).includes(kind)
}

export interface EngineActivityDetail {
  readonly failure?: "rate_limit" | "billing" | "transient" | "other"
  readonly waiting?: "permission" | "input"
  readonly tool?: { readonly name?: string; readonly id?: string }
  readonly compact?: { readonly trigger?: "manual" | "auto" }
  readonly subagent?: { readonly type?: string; readonly id?: string }
  readonly note?: string
  readonly quiet?: true
  readonly exit?: {
    readonly code?: number | null
    readonly signal?: string | null
    readonly lastLine?: string
  }
}

export const TASK_ACTIVITY_STATES = [
  "idle",
  "running",
  "turn_complete",
  "rate_limited",
  "permission_needed",
  "error",
  "dead",
] as const satisfies readonly DaemonTaskActivityState[]
export type TaskActivityState = DaemonTaskActivityState
const _everyStateListed: readonly (typeof TASK_ACTIVITY_STATES)[number][] = [] as readonly TaskActivityState[]
void _everyStateListed

export { reduceActivity } from "@sma1lboy/rove-daemon/daemon/activity/activity-reduce.ts"
import type { TaskActivityState as DaemonTaskActivityState } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
