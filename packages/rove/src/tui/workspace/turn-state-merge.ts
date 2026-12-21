import type { EngineActivityDetail, TaskActivityState } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import type { ChatTabTurnState } from "@sma1lboy/rove-core/engine/hooks/turn-detector.ts"

export interface HookTabState {
  readonly state: TaskActivityState
  readonly sessionId?: string
  readonly detail?: EngineActivityDetail
  readonly transcriptPath?: string
  readonly at?: number
}

export function activityTurnState(state: TaskActivityState): ChatTabTurnState | null {
  switch (state) {
    case "running":
      return "running"
    case "turn_complete":
      return "done"
    case "error":
      return "error"
    case "rate_limited":
      return "rate_limited"
    case "dead":
      return "dead"
    case "permission_needed":
      return "needs_input"
    case "idle":
      return null
  }
}

export function mergeTurnStates(
  hook: ReadonlyMap<string, HookTabState> | undefined,
  poll: ReadonlyMap<string, ChatTabTurnState>,
): ReadonlyMap<string, ChatTabTurnState> {
  if (!hook || hook.size === 0) return poll
  let out: Map<string, ChatTabTurnState> | null = null
  for (const [tabId, entry] of hook) {
    const turn = activityTurnState(entry.state)
    if (turn === null) continue
    if (!out) out = new Map(poll)
    out.set(tabId, turn)
  }
  return out ?? poll
}
