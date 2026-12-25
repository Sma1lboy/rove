import type { EngineActivityDetail, TaskActivityState } from "../contracts/contracts.ts"
import type { ChannelPayloads } from "../contracts/protocol.ts"
import type { EffectiveActivity } from "./activity-arbitrate.ts"
import type { EngineSessionInfo } from "./activity-reduce.ts"
import { type RollupCandidate, type RollupTabEntry, deriveTaskActivity, rollupCandidates } from "./activity-rollup.ts"

export type EngineStatePayload = ChannelPayloads["engine-state"]

export interface PayloadSource {
  readonly state: TaskActivityState
  readonly detail?: EngineActivityDetail
  readonly session?: EngineSessionInfo
  readonly at: number
}

export interface ReadableTabEntry extends RollupTabEntry {
  readonly effective: EffectiveActivity
}

export type TabLedger = ReadonlyMap<string, ReadonlyMap<string, ReadableTabEntry>>
export type TablessLedger = ReadonlyMap<string, RollupCandidate>

export function activityPayload(taskId: string, entry: PayloadSource, tabId?: string): EngineStatePayload {
  return {
    taskId,
    ...(tabId ? { tabId } : {}),
    state: entry.state,
    ...(entry.detail ? { detail: entry.detail } : {}),
    ...(entry.session ? { sessionId: entry.session.id } : {}),
    ...(entry.session?.transcriptPath ? { transcriptPath: entry.session.transcriptPath } : {}),
    at: entry.at,
  }
}

export function ledgerTaskIds(tabless: TablessLedger, tabs: TabLedger): Set<string> {
  return new Set([...tabless.keys(), ...tabs.keys()])
}

export function taskRollup(taskId: string, tabless: TablessLedger, tabs: TabLedger): RollupCandidate | undefined {
  return deriveTaskActivity(rollupCandidates(tabless.get(taskId), tabs.get(taskId)))
}

export function workingTaskIds(tabless: TablessLedger, tabs: TabLedger): string[] {
  const out: string[] = []
  for (const taskId of ledgerTaskIds(tabless, tabs)) {
    const derived = taskRollup(taskId, tabless, tabs)
    if (derived && derived.state !== "idle") out.push(taskId)
  }
  return out
}

export const WAITING_FAST_MS = 2 * 60_000

export function changingTaskIds(
  tabless: TablessLedger,
  tabs: TabLedger,
  now: number,
  viewed: (taskId: string) => boolean,
): string[] {
  const out: string[] = []
  for (const taskId of ledgerTaskIds(tabless, tabs)) {
    const candidates = rollupCandidates(tabless.get(taskId), tabs.get(taskId))
    if (candidates.some((one) => one.state === "running")) {
      out.push(taskId)
      continue
    }
    const derived = deriveTaskActivity(candidates)
    if (!derived || derived.state === "idle") continue
    if (now - derived.at < WAITING_FAST_MS || viewed(taskId)) out.push(taskId)
  }
  return out
}

export function liveSessions(tabs: TabLedger): EngineStatePayload[] {
  const out: EngineStatePayload[] = []
  for (const [taskId, entries] of tabs) {
    for (const [tabId, entry] of entries) {
      if (entry.effective.session) out.push(activityPayload(taskId, entry.effective, tabId))
    }
  }
  return out
}

export function replaySnapshot(tabless: TablessLedger, tabs: TabLedger): EngineStatePayload[] {
  const out: EngineStatePayload[] = []
  for (const taskId of ledgerTaskIds(tabless, tabs)) {
    const derived = taskRollup(taskId, tabless, tabs)
    if (derived && derived.state !== "idle") out.push(activityPayload(taskId, derived))
  }
  for (const [taskId, entries] of tabs) {
    for (const [tabId, entry] of entries) out.push(activityPayload(taskId, entry.effective, tabId))
  }
  return out
}
