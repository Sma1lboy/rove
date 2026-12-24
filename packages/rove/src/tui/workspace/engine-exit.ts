import type { TerminalTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { TabStatus } from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"
import type { HookTabState } from "./turn-state-merge"

export interface EngineExitView {
  readonly code: number | null
  readonly signal?: string | null
}

export function engineExitOf(
  tab: TerminalTab,
  status: TabStatus | undefined,
  hook: HookTabState | undefined,
  retriedSince: number | undefined,
  engineRunning = false,
): EngineExitView | null {
  if (tab.kind !== "engine" || status?.reason !== "dead" || engineRunning) return null
  if (retriedSince === status.since) return null
  const { code, signal } = hook?.detail?.exit ?? {}
  return { code: typeof code === "number" ? code : null, ...(signal ? { signal } : {}) }
}
