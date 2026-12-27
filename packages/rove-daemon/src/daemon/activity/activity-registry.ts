import type { EngineActivityDetail, EngineActivityKind, TaskActivityState } from "../contracts/contracts.ts"
import type { DaemonEventBus } from "../runtime/event-bus.ts"
import { type EffectiveActivity, type HookSlot, type ObservedSlot, recomputeTabActivity } from "./activity-arbitrate.ts"
import { type ActivityDebugSnapshot, buildActivityDebugSnapshot } from "./activity-debug-dump.ts"
import { ActivityLapseWatchdog, type LapseEntry, type LapseTarget } from "./activity-lapse.ts"
import {
  type EngineStatePayload,
  type PayloadSource,
  activityPayload,
  changingTaskIds,
  ledgerTaskIds,
  liveSessions,
  replaySnapshot,
  taskRollup,
  workingTaskIds,
} from "./activity-readers.ts"
import {
  type ActivityLivenessProbe,
  type EngineSessionInfo,
  STICKY_STATES,
  reduceActivity,
  resolveEngineStateTtlMs,
} from "./activity-reduce.ts"
import type { RollupCandidate } from "./activity-rollup.ts"

export {
  type ActivityLiveness,
  type ActivityLivenessProbe,
  type EngineSessionInfo,
  DEFAULT_ENGINE_STATE_TTL_MS,
  resolveEngineStateTtlMs,
} from "./activity-reduce.ts"
export {
  type EffectiveActivity,
  type HookSlot,
  type ObservedSlot,
  type TabActivitySlots,
  recomputeTabActivity,
} from "./activity-arbitrate.ts"
export { type RollupCandidate, deriveTaskActivity, rollupCandidates } from "./activity-rollup.ts"
export { MAX_UNKNOWN_REARMS } from "./activity-lapse.ts"
export type { EngineStatePayload } from "./activity-readers.ts"

interface ActivityEntry {
  state: TaskActivityState
  detail?: EngineActivityDetail
  at: number
  session?: EngineSessionInfo
  vendor?: string
  lapse?: ReturnType<typeof setTimeout>
}

interface TabHookEntry extends HookSlot {
  programAt?: number
  lapse?: ReturnType<typeof setTimeout>
}

interface TabEntry {
  hook?: TabHookEntry
  observed?: ObservedSlot
  screen?: { readonly at: number; readonly since?: number }
  effective: EffectiveActivity
}

const HELD_BY_OPEN_PROMPT: ReadonlySet<EngineActivityKind> = new Set(["turn-start", "turn-complete", "awaiting-input"])

const promptKey = (taskId: string, tabId: string): string => `${taskId}::${tabId}`

export type ObserveTabOutcome = "noop" | "observed-running" | "observed-idle" | "corrected-hook-running"

export class DaemonActivityRegistry {
  private readonly activity = new Map<string, ActivityEntry>()
  private readonly tabActivity = new Map<string, Map<string, TabEntry>>()
  private readonly openPrompts = new Set<string>()
  private readonly tabLineage = new Map<string, Map<string, { state: TaskActivityState; hookAt?: number }>>()

  constructor(
    private readonly bus: DaemonEventBus,
    private readonly staleMs = resolveEngineStateTtlMs(),
    private readonly now = () => Date.now(),
    private readonly livenessAt: ActivityLivenessProbe = () => Promise.resolve(undefined),
    private readonly taskExists: (taskId: string) => boolean = () => true,
  ) {
    this.lapse = new ActivityLapseWatchdog({
      staleMs: this.staleMs,
      now: this.now,
      livenessAt: (taskId, vendor, transcriptPath) => this.livenessAt(taskId, vendor, transcriptPath),
      entryAt: (target) => this.lapseEntry(target),
      retire: (target) => this.retireLapsed(target),
    })
  }

  private readonly lapse: ActivityLapseWatchdog

  report(
    taskId: string,
    kind: EngineActivityKind,
    detail?: EngineActivityDetail,
    tabId?: string,
    session?: EngineSessionInfo,
    vendor?: string,
    programAt?: number,
    at: number = this.now(),
  ): boolean {
    if (tabId) {
      const prompt = promptKey(taskId, tabId)
      if (programAt === undefined) {
        if (this.openPrompts.has(prompt) && HELD_BY_OPEN_PROMPT.has(kind)) return false
        this.openPrompts.delete(prompt)
      }
      const tabs = this.tabActivity.get(taskId) ?? new Map<string, TabEntry>()
      const prevTab = tabs.get(tabId)
      const lineage = this.tabLineage.get(taskId) ?? new Map<string, { state: TaskActivityState; hookAt?: number }>()
      const previous = lineage.get(tabId)
      if (at < Math.max(prevTab?.hook?.at ?? 0, previous?.hookAt ?? 0)) return true
      const state =
        programAt !== undefined && kind === "turn-complete"
          ? "turn_complete"
          : reduceActivity(prevTab?.effective.state ?? previous?.state, kind, detail)
      lineage.set(tabId, { state, hookAt: programAt === undefined ? at : previous?.hookAt })
      this.tabLineage.set(taskId, lineage)
      if (prevTab?.hook?.lapse) clearTimeout(prevTab.hook.lapse)
      const shownAt =
        prevTab?.effective.state === state && !(kind === "turn-start" && programAt === undefined)
          ? prevTab.effective.at
          : (programAt ?? at)
      const tabSession = session ?? prevTab?.hook?.session
      const tabVendor = vendor ?? prevTab?.hook?.vendor
      if (state === "idle") {
        tabs.delete(tabId)
      } else {
        const hook: TabHookEntry = {
          state,
          detail,
          at,
          session: tabSession,
          vendor: tabVendor,
          ...(programAt !== undefined ? { programAt } : {}),
        }
        if (!STICKY_STATES.has(state)) hook.lapse = this.lapse.arm({ taskId, tabId }, at)
        tabs.set(tabId, {
          hook,
          effective: {
            state,
            at: shownAt,
            source: "hook",
            ...(detail ? { detail } : {}),
            ...(tabVendor ? { vendor: tabVendor } : {}),
            ...(tabSession ? { session: tabSession } : {}),
          },
        })
      }
      if (tabs.size > 0) this.tabActivity.set(taskId, tabs)
      else this.tabActivity.delete(taskId)
      this.bus.publish("engine-state", this.payload(taskId, { state, detail, at: shownAt, session: tabSession }, tabId))
      this.publishRollup(taskId)
      return true
    }

    const prev = this.activity.get(taskId)
    if (prev && at < prev.at) return true
    if (prev?.lapse) clearTimeout(prev.lapse)
    const state = reduceActivity(prev?.state, kind, detail)
    const entry: ActivityEntry = {
      state,
      detail,
      at,
      session: session ?? prev?.session,
      vendor: vendor ?? prev?.vendor,
    }
    if (state !== "idle" && !STICKY_STATES.has(state)) {
      entry.lapse = this.lapse.arm({ taskId }, at)
    }
    this.activity.set(taskId, entry)
    this.publishRollup(taskId)
    return true
  }

  hasHookSince(taskId: string, tabId: string, at: number): boolean {
    const hookAt = this.tabLineage.get(taskId)?.get(tabId)?.hookAt
    const hook = this.tabActivity.get(taskId)?.get(tabId)?.hook
    return (hookAt !== undefined && hookAt >= at) || (hook?.state === "dead" && hook.at >= at)
  }

  reportProgramStatus(
    taskId: string,
    tabId: string,
    kind: EngineActivityKind,
    detail?: EngineActivityDetail,
    vendor?: string,
    programAt = this.now(),
  ): () => boolean {
    if (kind === "awaiting-input") this.openPrompts.add(promptKey(taskId, tabId))
    else this.openPrompts.delete(promptKey(taskId, tabId))
    this.report(taskId, kind, detail, tabId, undefined, vendor, programAt)
    const hook = this.tabActivity.get(taskId)?.get(tabId)?.hook
    if (hook?.lapse) {
      clearTimeout(hook.lapse)
      hook.lapse = undefined
    }
    const lineage = this.tabLineage.get(taskId)?.get(tabId)
    return () =>
      this.tabActivity.get(taskId)?.get(tabId)?.hook === hook && this.tabLineage.get(taskId)?.get(tabId) === lineage
  }

  hookAsks(taskId: string, tabId: string): boolean {
    return (
      this.tabActivity.get(taskId)?.get(tabId)?.hook?.state === "permission_needed" &&
      !this.openPrompts.has(promptKey(taskId, tabId))
    )
  }

  hookRunningVendor(taskId: string, tabId: string): string | undefined {
    const entry = this.tabActivity.get(taskId)?.get(tabId)
    return entry?.effective.source === "hook" && entry.effective.state === "running" ? entry.hook?.vendor : undefined
  }

  private hookAskOnScreen(taskId: string, tabId: string, entry: TabEntry, blocked: boolean, at: number): boolean {
    if (blocked) {
      entry.screen ??= { at }
      return false
    }
    if (!entry.screen) return false
    return this.report(taskId, "turn-start", undefined, tabId, undefined, undefined, undefined, at)
  }

  private rollup(taskId: string): RollupCandidate | undefined {
    return taskRollup(taskId, this.activity, this.tabActivity)
  }

  stateOf(taskId: string, tabId: string | null): TaskActivityState | undefined {
    if (tabId) return this.tabActivity.get(taskId)?.get(tabId)?.effective.state
    return this.rollup(taskId)?.state
  }

  entryOf(
    taskId: string,
    tabId: string | null,
  ): Pick<EffectiveActivity, "state" | "at" | "detail" | "session" | "askingSince"> | undefined {
    return tabId ? this.tabActivity.get(taskId)?.get(tabId)?.effective : this.rollup(taskId)
  }

  tablessOf(taskId: string): { readonly state: TaskActivityState; readonly at: number } | undefined {
    return this.activity.get(taskId)
  }

  private publishRollup(taskId: string): void {
    const derived = this.rollup(taskId)
    this.bus.publish("engine-state", this.payload(taskId, derived ?? { state: "idle", at: this.now() }))
  }

  clearTab(taskId: string, tabId: string): void {
    this.openPrompts.delete(promptKey(taskId, tabId))
    const tabs = this.tabActivity.get(taskId)
    const entry = tabs?.get(tabId)
    const lineage = this.tabLineage.get(taskId)
    lineage?.delete(tabId)
    if (lineage?.size === 0) this.tabLineage.delete(taskId)
    if (!tabs || !entry) return
    if (entry.hook?.lapse) clearTimeout(entry.hook.lapse)
    tabs.delete(tabId)
    if (tabs.size === 0) this.tabActivity.delete(taskId)
    this.bus.publish("engine-state", { taskId, tabId, state: "idle", at: this.now() })
    this.publishRollup(taskId)
  }

  private retireLapsed(target: LapseTarget): void {
    if (target.tabId) {
      const tabs = this.tabActivity.get(target.taskId)
      if (tabs) {
        tabs.delete(target.tabId)
        if (tabs.size === 0) this.tabActivity.delete(target.taskId)
      }
      this.bus.publish("engine-state", { taskId: target.taskId, tabId: target.tabId, state: "idle", at: this.now() })
    } else {
      this.activity.delete(target.taskId)
    }
    this.publishRollup(target.taskId)
  }

  private lapseEntry(target: LapseTarget): LapseEntry | undefined {
    if (target.tabId) {
      const entry = this.tabActivity.get(target.taskId)?.get(target.tabId)
      return entry?.screen ? undefined : entry?.hook
    }
    return this.activity.get(target.taskId)
  }

  reportScreen(taskId: string, tabId: string, blocked: boolean, at = this.now(), since?: number): boolean {
    if (!this.taskExists(taskId)) return false
    const tabs = this.tabActivity.get(taskId) ?? new Map<string, TabEntry>()
    const entry = tabs.get(tabId)
    const hook = entry?.hook
    if (entry && this.hookAsks(taskId, tabId)) return this.hookAskOnScreen(taskId, tabId, entry, blocked, at)
    if ((hook && STICKY_STATES.has(hook.state)) || blocked === Boolean(entry?.screen)) return false
    const screen = blocked ? { at, since } : undefined
    const observed = entry?.observed ?? (hook ? undefined : { state: "idle" as const, at })
    const effective = recomputeTabActivity({ hook, observed, screen }, at)
    if (!effective) return false
    if (hook && hook.programAt === undefined) {
      if (hook.lapse) clearTimeout(hook.lapse)
      hook.lapse = blocked ? undefined : this.lapse.arm({ taskId, tabId }, hook.at)
    }
    tabs.set(tabId, { hook, observed, screen, effective })
    this.tabActivity.set(taskId, tabs)
    this.bus.publish("engine-state", this.payload(taskId, effective, tabId))
    this.publishRollup(taskId)
    return true
  }

  observeTab(
    taskId: string,
    tabId: string,
    claim: "working" | "rest",
    opts: { vendor?: string; correctHookRunningAfterMs?: number } = {},
  ): ObserveTabOutcome {
    if (!this.taskExists(taskId)) return "noop"
    const tabs = this.tabActivity.get(taskId) ?? new Map<string, TabEntry>()
    const entry = tabs.get(tabId)
    const prev = entry?.effective
    const observed: ObservedSlot = {
      state: claim === "working" ? "running" : "idle",
      at: this.now(),
      vendor: opts.vendor ?? entry?.observed?.vendor ?? entry?.hook?.vendor,
      session: entry?.observed?.session ?? entry?.hook?.session,
    }
    const effective = recomputeTabActivity(
      { hook: entry?.hook, observed, screen: entry?.screen },
      observed.at,
      opts.correctHookRunningAfterMs ?? Number.POSITIVE_INFINITY,
    )
    if (!effective) return "noop"

    const hook = effective.source === "observed" ? undefined : entry?.hook

    if (entry && hook === entry.hook && prev && prev.state === effective.state && prev.source === effective.source) {
      entry.observed = observed
      return "noop"
    }
    if (hook === undefined && entry?.hook?.lapse) clearTimeout(entry.hook.lapse)

    tabs.set(tabId, { ...(hook ? { hook } : {}), observed, screen: entry?.screen, effective })
    this.tabActivity.set(taskId, tabs)
    this.bus.publish("engine-state", this.payload(taskId, effective, tabId))
    this.publishRollup(taskId)

    if (effective.source !== "observed") return "noop"
    if (effective.state === "running") return "observed-running"
    return prev?.source === "hook" ? "corrected-hook-running" : "observed-idle"
  }

  recordEngineDeath(
    taskId: string,
    tabId: string,
    exit: { code?: number | null; signal?: string | null; lastLine?: string },
    at: number,
  ): void {
    const tabs = this.tabActivity.get(taskId) ?? new Map<string, TabEntry>()
    const prev = tabs.get(tabId)
    if (prev?.hook && (prev.hook.programAt ?? prev.hook.at) > at) return
    if (prev?.hook?.lapse) clearTimeout(prev.hook.lapse)
    this.openPrompts.delete(promptKey(taskId, tabId))
    const detail: EngineActivityDetail = {
      exit: {
        ...(exit.code !== undefined ? { code: exit.code } : {}),
        ...(exit.signal !== undefined ? { signal: exit.signal } : {}),
        ...(exit.lastLine ? { lastLine: exit.lastLine } : {}),
      },
    }
    const vendor = prev?.hook?.vendor ?? prev?.observed?.vendor
    const session = prev?.hook?.session ?? prev?.observed?.session
    const hook: TabHookEntry = {
      state: "dead",
      at,
      detail,
      ...(vendor ? { vendor } : {}),
      ...(session ? { session } : {}),
    }
    const effective = recomputeTabActivity({ hook, ...(prev?.observed ? { observed: prev.observed } : {}) }, at)
    if (!effective) return
    tabs.set(tabId, { hook, ...(prev?.observed ? { observed: prev.observed } : {}), effective })
    this.tabActivity.set(taskId, tabs)
    this.bus.publish("engine-state", this.payload(taskId, effective, tabId))
    this.publishRollup(taskId)
  }

  retireEngineDeath(taskId: string, tabId: string, before: number): void {
    const entry = this.tabActivity.get(taskId)?.get(tabId)
    if (entry?.hook?.state !== "dead" || entry.hook.at > before) return
    const tabs = this.tabActivity.get(taskId)
    if (!tabs) return
    const effective = recomputeTabActivity(
      { ...(entry.observed ? { observed: entry.observed } : {}), ...(entry.screen ? { screen: entry.screen } : {}) },
      before,
    )
    if (effective) {
      tabs.set(tabId, { ...(entry.observed ? { observed: entry.observed } : {}), screen: entry.screen, effective })
      this.bus.publish("engine-state", this.payload(taskId, effective, tabId))
    } else {
      tabs.delete(tabId)
      this.bus.publish("engine-state", { taskId, tabId, state: "idle", at: this.now() })
    }
    this.publishRollup(taskId)
  }

  clearTask(taskId: string): void {
    const gone = this.activity.get(taskId)
    if (gone?.lapse) clearTimeout(gone.lapse)
    this.activity.delete(taskId)
    const tabs = this.tabActivity.get(taskId)
    this.tabActivity.delete(taskId)
    this.tabLineage.delete(taskId)
    if (tabs) {
      for (const [tabId, tabEntry] of tabs) {
        this.openPrompts.delete(promptKey(taskId, tabId))
        if (tabEntry.hook?.lapse) clearTimeout(tabEntry.hook.lapse)
        this.bus.publish("engine-state", { taskId, tabId, state: "idle", at: this.now() })
      }
    }
    if (gone || tabs) this.bus.publish("engine-state", { taskId, state: "idle", at: this.now() })
  }

  private taskIds(): Set<string> {
    return ledgerTaskIds(this.activity, this.tabActivity)
  }

  workingTaskIds(): string[] {
    return workingTaskIds(this.activity, this.tabActivity)
  }

  changingTaskIds(viewed: (taskId: string) => boolean): string[] {
    return changingTaskIds(this.activity, this.tabActivity, this.now(), viewed)
  }

  liveSessions(): EngineStatePayload[] {
    return liveSessions(this.tabActivity)
  }

  replaySnapshot(): EngineStatePayload[] {
    return replaySnapshot(this.activity, this.tabActivity)
  }

  debugSnapshot(): ActivityDebugSnapshot {
    const derived = new Map<string, RollupCandidate>()
    for (const taskId of this.taskIds()) {
      const entry = this.rollup(taskId)
      if (entry) derived.set(taskId, entry)
    }
    return buildActivityDebugSnapshot(derived, this.tabActivity)
  }

  close(): void {
    for (const entry of this.activity.values()) {
      if (entry.lapse) clearTimeout(entry.lapse)
    }
    for (const tabs of this.tabActivity.values()) {
      for (const entry of tabs.values()) {
        if (entry.hook?.lapse) clearTimeout(entry.hook.lapse)
      }
    }
    this.activity.clear()
    this.tabActivity.clear()
    this.tabLineage.clear()
  }

  private payload(taskId: string, entry: PayloadSource, tabId?: string): EngineStatePayload {
    return activityPayload(taskId, entry, tabId)
  }
}
