import { type EngineSessionInfo, STICKY_STATES } from "./activity-reduce.ts"
import type { EngineActivityDetail, TaskActivityState } from "./contracts.ts"

export interface HookSlot {
  readonly state: TaskActivityState
  readonly at: number
  readonly detail?: EngineActivityDetail
  readonly vendor?: string
  readonly session?: EngineSessionInfo
}

export interface ObservedSlot {
  readonly state: "running" | "idle"
  readonly at: number
  readonly vendor?: string
  readonly session?: EngineSessionInfo
}

export interface TabActivitySlots {
  hook?: HookSlot
  observed?: ObservedSlot
  screen?: { readonly at: number }
}

export interface EffectiveActivity {
  readonly state: TaskActivityState
  readonly at: number
  readonly source: "hook" | "screen" | "observed"
  readonly detail?: EngineActivityDetail
  readonly vendor?: string
  readonly session?: EngineSessionInfo
}

function fromHook(hook: HookSlot): EffectiveActivity {
  return {
    state: hook.state,
    at: hook.at,
    source: "hook",
    ...(hook.detail ? { detail: hook.detail } : {}),
    ...(hook.vendor ? { vendor: hook.vendor } : {}),
    ...(hook.session ? { session: hook.session } : {}),
  }
}

function fromObserved(observed: ObservedSlot, hook?: HookSlot): EffectiveActivity {
  return {
    state: observed.state,
    at: observed.at,
    source: "observed",
    ...((observed.vendor ?? hook?.vendor) ? { vendor: observed.vendor ?? hook?.vendor } : {}),
    ...((observed.session ?? hook?.session) ? { session: observed.session ?? hook?.session } : {}),
  }
}

function fromScreen(screen: { readonly at: number }, hook?: HookSlot, observed?: ObservedSlot): EffectiveActivity {
  const vendor = hook?.vendor ?? observed?.vendor
  const session = hook?.session ?? observed?.session
  return {
    state: "permission_needed",
    at: screen.at,
    source: "screen",
    ...(vendor ? { vendor } : {}),
    ...(session ? { session } : {}),
  }
}

export function recomputeTabActivity(
  slots: TabActivitySlots,
  now: number,
  correctHookRunningAfterMs: number = Number.POSITIVE_INFINITY,
): EffectiveActivity | undefined {
  const { hook, observed, screen } = slots
  if (hook) {
    if (hook.state === "dead" && observed?.state === "running" && observed.at > hook.at) {
      return fromObserved(observed, hook)
    }
    if (STICKY_STATES.has(hook.state)) return fromHook(hook)
    // A tie counts: a newer hook report drops the screen slot, so a surviving one arrived after the hook.
    if (screen && screen.at >= hook.at) return fromScreen(screen, hook, observed)
    if (
      hook.state === "running" &&
      observed?.state === "idle" &&
      observed.at >= hook.at &&
      now - hook.at >= correctHookRunningAfterMs
    ) {
      return fromObserved(observed, hook)
    }
    return fromHook(hook)
  }
  if (screen) return fromScreen(screen, undefined, observed)
  if (observed) return fromObserved(observed)
  return undefined
}
