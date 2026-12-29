import type { EngineRoute } from "../quota/engine-fallback.ts"
import type { AutomationEventTrigger } from "./automation-event-contracts.ts"
export { engineQueue, routineQueue } from "../quota/engine-fallback.ts"
import type { VendorId } from "../contracts/contracts.ts"
import type { DeliveryMissingCause, DeliveryStatus } from "../contracts/delivery-contracts.ts"
import type { SkipVerdict } from "../contracts/runnability-contracts.ts"

export {
  AUTOMATION_EVENT_KINDS,
  automationTriggerMode,
  eventPrecheckEnv,
  formatEventTrigger,
  formatEventTriggers,
  globMatch,
  hasAutomationEventTrigger,
  isAutomationEventKind,
  matchEventFilter,
  matchEventTrigger,
  normalizeEventTriggers,
  parseEventTriggers,
  triggersWantWebhook,
  type AutomationEventFilter,
  type AutomationEventKind,
  type AutomationEventTrigger,
  type AutomationTriggerEvent,
  type AutomationTriggerMode,
} from "./automation-event-contracts.ts"

export interface TaskRoutineLink {
  readonly automationId: string
}

export const PRECHECK_FIRE_ON = ["pass", "change", "recover", "break"] as const
export type PrecheckFireOn = (typeof PRECHECK_FIRE_ON)[number]

export interface AutomationTimedCommand {
  readonly command: string
  readonly timeoutSeconds: number
}

export interface AutomationPrecheck extends AutomationTimedCommand {
  readonly fireOn?: Exclude<PrecheckFireOn, "pass">
}

export interface Automation {
  readonly id: string
  readonly name: string
  readonly repo?: string
  readonly workDir?: string
  readonly prompt: string
  readonly vendor?: VendorId
  readonly model?: string
  readonly modelEffort?: string
  readonly schedule?: string
  readonly eventTriggers?: readonly AutomationEventTrigger[]
  readonly precheck?: AutomationPrecheck
  readonly script?: AutomationTimedCommand
  readonly notify?: boolean
  readonly baseRef?: string
  readonly persistentSession?: boolean
  readonly newConversation?: boolean
  readonly scrubEnv?: boolean
  readonly envAllow?: readonly string[]
  readonly target?: { readonly kind: "existing-tab"; readonly taskId: string; readonly tabId: string }
  readonly webhook?: { readonly secret: string }
  readonly engineFallback?: string
  readonly engineRoute?: EngineRoute
  readonly restartEngine?: boolean
  readonly failureStreak?: { count: number; repeats: number; reason: string; runNumber: number; retryAt: string }
  readonly sessionTaskId?: string
  readonly tag?: string
  readonly enabled: boolean
  readonly nextRunAt?: string
  readonly missedRunGraceMinutes: number
  readonly lastOccurrenceAt?: string
  readonly createdAt: string
  readonly updatedAt: string
}

export type AutomationRunStatus =
  | "dispatched"
  | "revived"
  | "skipped_cancelled"
  | "skipped_precheck"
  | "skipped_blocked"
  | "skipped_missed"
  | "skipped_unavailable"
  | "dispatch_failed"
  | "ran"
  | "script_failed"

export function automationRunNeedsAttention(status: AutomationRunStatus): boolean {
  return status === "dispatch_failed" || status === "skipped_unavailable" || status === "script_failed"
}

export const ROUTINE_PAUSE_AFTER_FAILURES = 4

export function routinePausedByFailures(routine: Pick<Automation, "enabled" | "failureStreak">): boolean {
  return !routine.enabled && (routine.failureStreak?.count ?? 0) >= ROUTINE_PAUSE_AFTER_FAILURES
}

export interface AutomationPrecheckResult {
  readonly exitCode: number | null
  readonly timedOut: boolean
  readonly stdout: string
  readonly stderr: string
  readonly durationMs: number
}

export type AutomationTrigger = "scheduled" | "manual" | "webhook" | "event"

export interface AutomationRun {
  readonly id: string
  readonly automationId: string
  readonly engineModel?: string
  readonly engineSwitch?: "quota" | "startup" | "recovered"
  readonly engine?: string
  readonly runNumber: number
  readonly scheduledFor: string
  readonly status: AutomationRunStatus
  readonly trigger: AutomationTrigger
  readonly event?: string
  readonly taskId?: string
  readonly tabId?: string
  readonly precheckResult?: AutomationPrecheckResult
  readonly blocked?: SkipVerdict
  readonly error?: string
  readonly at: string
  readonly deliveryId?: string
  readonly promptHash?: string
  readonly promptElided?: true
  readonly compactedAt?: string
  readonly response?: AutomationRunResponse
  readonly deliveryStatus?: DeliveryStatus | "rate-limited"
  readonly deliveryMissing?: { readonly cause: DeliveryMissingCause; readonly reason: string }
}

export interface AutomationRunResponse {
  readonly text: string
  readonly at: string
}

export const ROUTINE_RESPONSE_MAX_CHARS = 32_000

export const ROUTINE_RESPONSE_WINDOW_MS = 2 * 60 * 60_000

export function routineRunResponseState(
  run: Pick<AutomationRun, "status" | "at" | "response" | "deliveryStatus">,
  nowMs: number,
): "responded" | "awaiting" | "missing" | null {
  if (run.response) return "responded"
  if (run.status !== "dispatched" && run.status !== "revived") return null
  if (run.deliveryStatus === "quiet" || run.deliveryStatus === "rate-limited") return null
  if (run.deliveryStatus === "missing") return "missing"
  if (run.deliveryStatus === "awaiting") return "awaiting"
  return nowMs - Date.parse(run.at) > ROUTINE_RESPONSE_WINDOW_MS ? "missing" : "awaiting"
}

export interface AutomationPatch {
  readonly engineFallback?: string | null
  readonly tag?: string
  readonly name?: string
  readonly prompt?: string
  readonly vendor?: VendorId | null
  readonly model?: string | null
  readonly modelEffort?: string | null
  readonly schedule?: string | null
  readonly eventTriggers?: readonly AutomationEventTrigger[] | null
  readonly precheck?: AutomationPrecheck | null
  readonly script?: AutomationTimedCommand | null
  readonly notify?: boolean
  readonly baseRef?: string | null
  readonly enabled?: boolean
  readonly missedRunGraceMinutes?: number
  readonly persistentSession?: boolean
  readonly newConversation?: boolean
  readonly scrubEnv?: boolean
  readonly envAllow?: readonly string[] | null
  readonly target?: Automation["target"] | null
  readonly webhook?: Automation["webhook"] | null
  readonly sessionTaskId?: string | null
}
