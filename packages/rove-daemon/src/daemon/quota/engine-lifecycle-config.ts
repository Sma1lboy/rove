import { readFileSync } from "node:fs"
import { AUTO_CONTINUE_KEY } from "../contracts/attention-contracts.ts"
import { defaultUiPrefsStatePath } from "../infra/product-paths.ts"
import { DEFAULT_RESTORE_GATE, type RestoreGatePolicy } from "../pty/pty-restore-gate.ts"

export const RESTORE_CONCURRENCY_KEY = "pty.restoreConcurrency"
export const RESTORE_STAGGER_KEY = "pty.restoreStaggerMs"
export const IDLE_EVICT_ABOVE_KEY = "engine.idleEvictAbove"
export const IDLE_EVICT_AFTER_KEY = "engine.idleEvictAfterMinutes"
export const DEFAULT_IDLE_EVICT_AFTER_MINUTES = 30

export interface IdleEvictConfig {
  readonly limit: number
  readonly cooldownMs: number
}

function intIn(value: unknown, min: number, max: number): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : undefined
}

function readState(statePath: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(readFileSync(statePath, "utf8")) as unknown
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export function restoreGatePolicy(statePath = defaultUiPrefsStatePath()): RestoreGatePolicy {
  const state = readState(statePath)
  return {
    ...DEFAULT_RESTORE_GATE,
    maxStarting: intIn(state[RESTORE_CONCURRENCY_KEY], 0, 64) ?? DEFAULT_RESTORE_GATE.maxStarting,
    staggerMs: intIn(state[RESTORE_STAGGER_KEY], 0, 5_000) ?? DEFAULT_RESTORE_GATE.staggerMs,
  }
}

export function autoContinueEnabled(statePath = defaultUiPrefsStatePath()): boolean {
  return readState(statePath)[AUTO_CONTINUE_KEY] !== false
}

export function idleEvictConfig(statePath = defaultUiPrefsStatePath()): IdleEvictConfig | null {
  const state = readState(statePath)
  const limit = intIn(state[IDLE_EVICT_ABOVE_KEY], 1, 1_000)
  if (limit === undefined) return null
  const minutes = intIn(state[IDLE_EVICT_AFTER_KEY], 1, 10_080) ?? DEFAULT_IDLE_EVICT_AFTER_MINUTES
  return { limit, cooldownMs: minutes * 60_000 }
}
