import type { EngineActivityDetail, TaskActivityState } from "../contracts/contracts.ts"
import type { EffectiveActivity } from "./activity-arbitrate.ts"

export interface DumpableEntry {
  readonly state: TaskActivityState
  readonly at: number
  readonly vendor?: string
  readonly detail?: EngineActivityDetail
  readonly lapse?: unknown
}

export interface DumpableTabEntry {
  readonly effective: EffectiveActivity
  readonly hook?: { readonly lapse?: unknown }
}

export interface ActivityDebugTask {
  readonly state: TaskActivityState
  readonly at: number
  readonly vendor?: string
  readonly lapseArmed: boolean
  readonly detail?: EngineActivityDetail
}

export interface ActivityDebugTab extends ActivityDebugTask {
  readonly observed?: true
  readonly source: EffectiveActivity["source"]
  readonly exit?: EngineActivityDetail["exit"]
}

export interface ActivityDebugSnapshot {
  readonly tasks: Record<string, ActivityDebugTask>
  readonly tabs: Record<string, Record<string, ActivityDebugTab>>
}

export function buildActivityDebugSnapshot(
  activity: ReadonlyMap<string, DumpableEntry>,
  tabActivity: ReadonlyMap<string, ReadonlyMap<string, DumpableTabEntry>>,
): ActivityDebugSnapshot {
  const tasks: Record<string, ActivityDebugTask> = {}
  for (const [taskId, e] of activity) {
    tasks[taskId] = {
      state: e.state,
      at: e.at,
      ...(e.vendor ? { vendor: e.vendor } : {}),
      lapseArmed: e.lapse !== undefined,
      ...(e.detail ? { detail: e.detail } : {}),
    }
  }
  const tabs: Record<string, Record<string, ActivityDebugTab>> = {}
  for (const [taskId, tabMap] of tabActivity) {
    const out: Record<string, ActivityDebugTab> = {}
    for (const [tabId, e] of tabMap) {
      out[tabId] = {
        state: e.effective.state,
        at: e.effective.at,
        ...(e.effective.vendor ? { vendor: e.effective.vendor } : {}),
        ...(e.effective.source === "observed" ? { observed: true as const } : {}),
        ...(e.effective.detail?.exit ? { exit: e.effective.detail.exit } : {}),
        ...(e.effective.detail ? { detail: e.effective.detail } : {}),
        lapseArmed: e.hook?.lapse !== undefined,
        source: e.effective.source,
      }
    }
    tabs[taskId] = out
  }
  return { tasks, tabs }
}
