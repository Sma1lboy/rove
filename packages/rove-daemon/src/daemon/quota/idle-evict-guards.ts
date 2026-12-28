import { evictPtySession } from "../activity/activity-observer-io.ts"
import type { DaemonActivityRegistry } from "../activity/activity-registry.ts"
import type { OpenTurns } from "../activity/open-turns.ts"
import type { AutomationsStore } from "../automations/automations-store.ts"
import type { DaemonOrchestrator, TaskActivityState } from "../contracts/contracts.ts"
import { logDaemonInfo } from "../infra/crash-log.ts"
import { defaultUiPrefsStatePath } from "../infra/product-paths.ts"
import type { DaemonRuntimeAdapter } from "../runtime/runtime.ts"
import type { AttentionInboxStore } from "../stores/attention-inbox.ts"
import type { DeliveriesStore } from "../stores/deliveries-store.ts"
import type { GatesStore } from "../stores/gates-store.ts"
import { type SharedTabs, rowReopening } from "../stores/tabs-ops.ts"
import { type IdleEvictDeps, type LiveEngine, createIdleEvictor, tabResumes } from "./engine-idle-evict.ts"
import { idleEvictConfig } from "./engine-lifecycle-config.ts"

export interface IdleEvictGuardDeps {
  readonly homeDir?: string
  readonly orch: Pick<DaemonOrchestrator, "getTask" | "listTasks">
  readonly runtime: Pick<
    DaemonRuntimeAdapter,
    "canResumeEngine" | "commandsRunning" | "timersWaiting" | "screenAsks" | "sessionTranscript" | "defaultTaskVendor"
  >
  readonly activity: Pick<DaemonActivityRegistry, "stateOf" | "tablessOf">
  readonly automations: Pick<AutomationsStore, "list">
  readonly deliveries: Pick<DeliveriesStore, "awaitingOn" | "claims">
  readonly tabsOf: (taskId: string) => SharedTabs | null
  readonly gates?: Pick<GatesStore, "list">
  readonly inbox?: Pick<AttentionInboxStore, "held">
  readonly turns?: Pick<OpenTurns, "isOpen">
  readonly inUse?: (taskId: string, tabId: string) => boolean
}

const TIMER_LIFE_MS = 7 * 24 * 60 * 60_000

const atRest = (state: TaskActivityState | undefined): boolean =>
  state === undefined || state === "idle" || state === "turn_complete"

export function idleEvictGuards(deps: IdleEvictGuardDeps): Pick<IdleEvictDeps, "heldBy" | "busyInside"> {
  const { orch, runtime, activity } = deps
  const tabOf = (taskId: string, tabId: string) => deps.tabsOf(taskId)?.tabs.find((tab) => tab.id === tabId)

  const working = ({ taskId, tabId, status }: LiveEngine): boolean => {
    const filed = deps.inbox?.held(taskId, tabId)?.state
    return (
      !atRest(activity.stateOf(taskId, tabId)) ||
      !atRest(activity.tablessOf(taskId)?.state) ||
      (status !== undefined && status !== "idle" && status !== "done") ||
      (filed !== undefined && filed !== "turn_complete") ||
      (deps.gates?.list({ taskId }).length ?? 0) > 0 ||
      deps.turns?.isOpen(taskId, tabId) === true ||
      deps.deliveries.awaitingOn(taskId, tabId).length > 0 ||
      deps.deliveries.claims.isClaimed(taskId, tabId)
    )
  }

  const hasBusyWorker = (taskId: string, tabId: string): boolean =>
    orch
      .listTasks()
      .some(
        (task) =>
          task.dispatcher?.taskId === taskId &&
          task.dispatcher.tabId === tabId &&
          !task.archived &&
          !task.deletion &&
          (!atRest(activity.stateOf(task.id, null)) || deps.deliveries.awaitingOn(task.id, null).length > 0),
      )

  return {
    heldBy(engine) {
      const { taskId, tabId } = engine
      const task = orch.getTask(taskId)
      const tab = tabOf(taskId, tabId)
      if (!task?.worktreePath || task.deletion || !tab || rowReopening(tab) || !tabResumes(runtime, tab, task.vendor))
        return "cannot be resumed"
      if (task.pinned) return "pinned"
      if (working(engine) || task.quotaResume || hasBusyWorker(taskId, tabId)) return "working or waiting"
      if (
        task.connector ||
        task.routine ||
        task.autoFixCi ||
        deps.automations.list().some((a) => a.sessionTaskId === taskId || a.target?.taskId === taskId)
      )
        return "used by a bot or a routine"
      return deps.inUse?.(taskId, tabId) ? "open or holding a queued prompt" : null
    },
    async busyInside({ taskId, tabId, key }) {
      const task = orch.getTask(taskId)
      const tab = tabOf(taskId, tabId)
      if (!task?.worktreePath || typeof tab?.sessionId !== "string") return "cannot be resumed"
      const vendor = typeof tab.vendor === "string" ? tab.vendor : (task.vendor ?? runtime.defaultTaskVendor)
      if (runtime.sessionTranscript && !(await runtime.sessionTranscript(vendor, tab.sessionId, task.worktreePath)))
        return "without a saved conversation"
      if (await runtime.screenAsks?.(vendor, key, deps.homeDir, true)) return "asking on screen"
      const running = await runtime.commandsRunning?.(task, [tab])
      if (running !== false)
        return running ? "running a background command" : "in an engine that does not list its background commands"
      const waits = await runtime.timersWaiting?.(vendor, tab.sessionId, Date.now() - TIMER_LIFE_MS)
      return waits ? "waiting on a timer" : null
    },
  }
}

export const idleEvictorFor = (deps: IdleEvictGuardDeps) =>
  createIdleEvictor({
    config: () => idleEvictConfig(defaultUiPrefsStatePath(deps.homeDir)),
    ...idleEvictGuards(deps),
    evict: ({ key, generation, offset }) => evictPtySession(deps.homeDir, key, generation, offset),
    log: logDaemonInfo,
  })
