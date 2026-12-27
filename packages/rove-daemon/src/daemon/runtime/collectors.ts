import { programStatusActivity } from "../activity/program-status-activity"
import { watchProgramStatus } from "../activity/program-status-watch"
import { sessionClosed } from "../pty/pty-exit-watch"

import type { DaemonRpcClient } from "../../client/rpc.ts"
import { createActivityObserverIo, evictPtySession } from "../activity/activity-observer-io.ts"
import { startActivityObserver } from "../activity/activity-observer.ts"
import type { DaemonActivityRegistry } from "../activity/activity-registry.ts"
import { DEFAULT_CONTEXT_USAGE_TICK_MS, startContextUsageCollector } from "../activity/context-usage-collector.ts"
import {
  DEFAULT_TRANSCRIPT_ACTIVITY_TICK_MS,
  startTranscriptActivityCollector,
} from "../activity/transcript-activity-collector.ts"
import type { DispatchRunnability } from "../automations/automation-dispatch.ts"
import { hasPrEventRoutine, startAutomationEventWatcher } from "../automations/automation-events.ts"
import {
  defaultGithubPollStatePath,
  defaultGithubPollerIo,
  startGithubEventPoller,
} from "../automations/automation-github-poller.ts"
import { DEFAULT_AUTOMATION_TICK_MS, startAutomationRunner } from "../automations/automation-runner.ts"
import type { AutomationsStore } from "../automations/automations-store.ts"
import type { ChannelName } from "../contracts/channels.ts"
import type { DaemonOrchestrator, UpdateInfo } from "../contracts/contracts.ts"
import { startDocWatch } from "../docs/doc-watch.ts"
import { logDaemonError, logDaemonInfo } from "../infra/crash-log.ts"
import { DEFAULT_AUTO_FIX_TICK_MS, needsPrPoll, startAutoFixRunner } from "../pr/auto-fix-ci.ts"
import { makePrRefreshReader } from "../pr/pr-refresh-setting.ts"
import { DEFAULT_PR_STATUS_POLL_MS, type PrSettledListener, startPrStatusPoller } from "../pr/pr-status-collector.ts"
import type { PtyOwnerResolver } from "../pty/pty-exit-watch.ts"
import { DEFAULT_AUTO_TITLE_POLL_MS, pinnedConversation, startAutoTitlePoller } from "../quota/auto-title-poller.ts"
import { evictIdleEngines, tabResumes } from "../quota/engine-idle-evict.ts"
import { idleEvictConfig } from "../quota/engine-lifecycle-config.ts"
import { syncEngineTitle } from "../quota/engine-title-sync.ts"
import { DEFAULT_QUOTA_RESUME_TICK_MS, startQuotaResumeRunner } from "../quota/quota-resume.ts"
import { type QuotaUsageCache, startQuotaUsagePoller } from "../quota/quota-usage-cache.ts"
import { DEFAULT_SCHEDULED_START_TICK_MS, startScheduledStartRunner } from "../quota/scheduled-start.ts"
import { failureReporter } from "../quota/turn-failure-report.ts"
import { type DeliveryDeps, sweepStalledDeliveries } from "../stores/delivery-ops.ts"
import { type SharedTabs, rowUpdating } from "../stores/tabs-ops.ts"
import { resolvePtyOwner } from "../worktree/cwd-task.ts"
import { DEFAULT_LOW_DISK_TICK_MS, readDisk, startLowDiskWatch } from "../worktree/low-disk-watch.ts"
import { startRemountWatch } from "../worktree/remount-watch.ts"
import {
  DEFAULT_WORKTREE_CHANGES_TICK_MS,
  startWorktreeChangesCollector,
} from "../worktree/worktree-changes-collector.ts"
import type { DaemonEventBus } from "./event-bus.ts"
import {
  DEFAULT_KEYBINDINGS_DEBOUNCE_MS,
  defaultKeybindingsPath,
  startKeybindingsWatcher,
} from "./keybindings-watcher.ts"
import type { DaemonRuntimeAdapter } from "./runtime.ts"
import { DEFAULT_STATE_DEBOUNCE_MS, startStateWatcher } from "./state-watcher.ts"
import { startTicker } from "./ticker.ts"
import { DEFAULT_UI_PREFS_DEBOUNCE_MS, defaultUiPrefsStatePath, startUiPrefsWatcher } from "./ui-prefs-watcher.ts"

const DEFAULT_UPDATE_POLL_MS = 6 * 60 * 60 * 1000

export interface DaemonCollectorOptions {
  readonly homeDir?: string
  readonly isViewed?: (taskId: string) => boolean
  readonly checkUpdate?: () => Promise<UpdateInfo | null>
  readonly updatePollMs?: number
  readonly autoTitlePollMs?: number
  readonly prStatusPollMs?: number
  readonly uiPrefsDebounceMs?: number
  readonly keybindingsDebounceMs?: number
  readonly worktreeChangesTickMs?: number
  readonly transcriptActivityTickMs?: number
  readonly contextUsageTickMs?: number
  readonly quotaResumeTickMs?: number
  readonly scheduledStartTickMs?: number
  readonly autoFixTickMs?: number
  readonly quotaUsageTickMs?: number
  readonly automationTickMs?: number
  readonly githubPollMs?: number
  readonly lowDiskTickMs?: number
  readonly docsTickMs?: number
  readonly ownerOf?: PtyOwnerResolver
  readonly turns?: import("../activity/open-turns.ts").OpenTurns
  readonly onLiveEngine?: (taskId: string, tabId: string, vendor: string | null) => void
  readonly onPromptClosed?: (taskId: string, tabId: string, at: number) => void
  readonly onLooked?: import("../activity/activity-observer.ts").ActivityObserverIo["onLooked"]
  readonly onPrSettled?: PrSettledListener
  readonly tabsOf?: (taskId: string) => SharedTabs | null
}

export interface AutomationCollectorDeps {
  readonly store: AutomationsStore
  readonly deliveryDeps: DeliveryDeps
  readonly link: DaemonRpcClient | (() => DaemonRpcClient)
  readonly mods?: () => import("../../mods/runtime.ts").ModRuntime | null
  readonly inbox?: import("../automations/automation-runner.ts").RunnerInbox
  readonly gates?: import("../stores/gate-handoff.ts").GateLedger
  readonly runnability?: DispatchRunnability
  readonly dispatches?: import("../automations/automation-runner.ts").RunnerDeps["dispatches"]
  readonly pendingStarts?: import("../stores/pending-starts-store.ts").PendingStartsStore
  readonly socketPath?: string
  readonly stopping?: AbortSignal
}

export function createProtocolUpgradeReporter(
  orch: Pick<DaemonOrchestrator, "getTask" | "setCommand">,
  runtime: Pick<DaemonRuntimeAdapter, "resolveProtocolUpgrade">,
): (
  taskId: string,
  tabId: string,
  evidence: { readonly walkVendor: string | null; readonly title: string },
) => void | Promise<void> {
  return (taskId, tabId, evidence) => {
    if (tabId !== "tab-1") return
    const task = orch.getTask(taskId)
    if (!task) return
    const upgrade = runtime.resolveProtocolUpgrade?.(task, evidence)
    if (!upgrade) return
    return orch
      .setCommand(taskId, upgrade.command, upgrade.vendor)
      .then(() =>
        logDaemonInfo(
          "protocol-sniff",
          `upgraded task ${taskId} to the ${upgrade.vendor} protocol from its live session`,
        ),
      )
      .catch((err) => logDaemonError("protocol-sniff", err))
  }
}

const MACHINE_HUB_GATE_MS = 1_000
const MACHINE_HUB_IDLE_MS = 15_000

function gateMachineHub(
  start: NonNullable<DaemonRuntimeAdapter["startMachineHub"]>,
  bus: DaemonEventBus,
  hasSubscribersFor: (channel: ChannelName) => boolean,
): () => void {
  let stop: (() => void) | null = null
  let idleSince: number | null = null
  const tick = (): void => {
    try {
      if (hasSubscribersFor("machines")) {
        idleSince = null
        stop ??= start(bus)
      } else if (stop) {
        idleSince ??= Date.now()
        if (Date.now() - idleSince >= MACHINE_HUB_IDLE_MS) {
          stop()
          stop = null
        }
      }
    } catch (err) {
      logDaemonError("machine-hub", err)
    }
  }
  tick()
  const timer = setInterval(tick, MACHINE_HUB_GATE_MS)
  timer.unref?.()
  return () => {
    clearInterval(timer)
    stop?.()
  }
}

type CollectorInbox = Pick<
  import("../stores/attention-inbox").AttentionInboxStore,
  "record" | "deleteEpisode" | "claimStatus" | "takenBeforeBoot" | "settledBeforeBoot" | "held"
>

function startActivityCollectors(
  orch: DaemonOrchestrator,
  runtime: DaemonRuntimeAdapter,
  hasSubscribersFor: (channel: ChannelName) => boolean,
  options: DaemonCollectorOptions,
  ownerOf: PtyOwnerResolver,
  automations?: AutomationCollectorDeps,
  activity?: DaemonActivityRegistry,
  inbox?: CollectorInbox,
): Array<() => void | Promise<void>> {
  const receiveStatus = activity
    ? programStatusActivity(activity, (id) => !!orch.getTask(id), inbox, automations?.deliveryDeps, ownerOf, {
        turns: options.turns,
        turnOver: runtime.programStatusTurnOver?.bind(runtime),
        promptClosed: options.onPromptClosed,
        reportFailure: automations && failureReporter(orch, runtime, automations.link, activity, options.tabsOf),
      })
    : undefined
  const stopStatusWatch = receiveStatus
    ? watchProgramStatus(receiveStatus, {
        homeDir: options.homeDir,
        onClosed: activity && sessionClosed(activity, ownerOf, options.turns),
      })
    : async () => {}
  const upgradeProtocol = createProtocolUpgradeReporter(orch, runtime)
  const { tabsOf } = options
  const conversationTitle = runtime.conversationTitle?.bind(runtime)
  const engineTitle =
    tabsOf && conversationTitle
      ? (taskId: string, tabId: string, title: string) =>
          syncEngineTitle(
            { orch, tabsOf, conversationTitle, defaultVendor: runtime.defaultTaskVendor },
            taskId,
            tabId,
            title,
          ).catch((err) => logDaemonError("engine-title-sync", err))
      : undefined
  const stopActivityObserver = activity
    ? startActivityObserver(
        activity,
        {
          ...createActivityObserverIo(
            options.homeDir,
            runtime,
            {
              recordEngineDeath: (taskId, tabId, exit, at) => {
                if (!inbox?.settledBeforeBoot(taskId, tabId, at)) activity.recordEngineDeath(taskId, tabId, exit, at)
              },
            },
            ownerOf,
            options.turns,
            (taskId, tabId) => tabsOf?.(taskId)?.tabs.some((t) => t.id === tabId && rowUpdating(t)) ?? false,
          ),
          onEngineEvidence: (taskId, tabId, evidence) => {
            options.onLiveEngine?.(taskId, tabId, evidence.walkVendor)
            const titled = engineTitle?.(taskId, tabId, evidence.title)
            const upgraded = upgradeProtocol(taskId, tabId, evidence)
            return titled ? Promise.all([titled, upgraded]).then(() => undefined) : upgraded
          },
          onProgramStatusEvent: receiveStatus,
          onLooked: options.onLooked,
          onScreenAsks: async (taskId, tabId, blocked, since) => {
            if (!automations) return
            const link = typeof automations.link === "function" ? automations.link() : automations.link
            await link.request("engine.reportEvent", { source: "screen", taskId, tabId, blocked, since })
          },
          onLiveEngines: (engines, now) =>
            evictIdleEngines(engines, now, {
              config: () => idleEvictConfig(defaultUiPrefsStatePath(options.homeDir)),
              guards: {
                isIdle: (taskId, tabId) => activity.stateOf(taskId, tabId) === undefined,
                hasPendingWork: (taskId, tabId) =>
                  (automations?.deliveryDeps.deliveries.awaitingOn(taskId, tabId).length ?? 0) > 0 ||
                  (automations?.store.list().some((a) => a.sessionTaskId === taskId) ?? true),
                isPinned: (taskId) => orch.getTask(taskId)?.pinned === true,
                canResume: (taskId, tabId) => {
                  const tab = tabsOf?.(taskId)?.tabs.find((t) => t.id === tabId)
                  return tab !== undefined && tabResumes(runtime, tab, orch.getTask(taskId)?.vendor)
                },
              },
              evict: (key, generation) => evictPtySession(options.homeDir, key, generation),
              log: logDaemonInfo,
            }),
        },
        () => hasSubscribersFor("engine-state"),
        { ownerOf },
      )
    : () => {}
  return [stopActivityObserver, stopStatusWatch]
}

function startUpdatePoller(
  runtime: DaemonRuntimeAdapter,
  bus: DaemonEventBus,
  options: DaemonCollectorOptions,
): () => void {
  const checkUpdate = options.checkUpdate ?? runtime.checkLatestVersion
  const updatePollMs = options.updatePollMs ?? DEFAULT_UPDATE_POLL_MS
  if (updatePollMs <= 0) return () => {}
  const pollUpdate = (): void => {
    void checkUpdate()
      .then((info) => bus.publish("update", { info }))
      .catch((err) => logDaemonError("update-poller", err))
  }
  pollUpdate()
  const updateTimer = setInterval(pollUpdate, updatePollMs)
  updateTimer.unref?.()
  return () => clearInterval(updateTimer)
}

function startWatcherAndTelemetryCollectors(
  orch: DaemonOrchestrator,
  runtime: DaemonRuntimeAdapter,
  bus: DaemonEventBus,
  hasSubscribersFor: (channel: ChannelName) => boolean,
  options: DaemonCollectorOptions,
  activity?: DaemonActivityRegistry,
): Array<() => void | Promise<void>> {
  const { tabsOf } = options
  return [
    startAutoTitlePoller(
      orch,
      runtime,
      options.autoTitlePollMs ?? DEFAULT_AUTO_TITLE_POLL_MS,
      () => hasSubscribersFor("task.snapshot"),
      tabsOf ? (taskId) => pinnedConversation(tabsOf(taskId)) : undefined,
    ),
    startUiPrefsWatcher(bus, {
      statePath: defaultUiPrefsStatePath(options.homeDir),
      debounceMs: options.uiPrefsDebounceMs ?? DEFAULT_UI_PREFS_DEBOUNCE_MS,
    }),
    startStateWatcher(
      bus,
      defaultUiPrefsStatePath(options.homeDir),
      options.uiPrefsDebounceMs ?? DEFAULT_STATE_DEBOUNCE_MS,
    ),
    runtime.startMachineHub ? gateMachineHub(runtime.startMachineHub, bus, hasSubscribersFor) : () => {},
    runtime.startSandboxIdleWatch?.(bus) ?? (() => {}),
    runtime.startAttachmentSweep?.((line) => logDaemonInfo("attachments", line)) ?? (() => {}),
    runtime.startWorktreePoolSweep?.((line) => logDaemonInfo("worktree-pool", line)) ?? (() => {}),
    startKeybindingsWatcher(bus, {
      path: defaultKeybindingsPath(options.homeDir),
      debounceMs: options.keybindingsDebounceMs ?? DEFAULT_KEYBINDINGS_DEBOUNCE_MS,
    }),
    startWorktreeChangesCollector(
      orch,
      runtime,
      bus,
      options.worktreeChangesTickMs ?? DEFAULT_WORKTREE_CHANGES_TICK_MS,
      () => hasSubscribersFor("worktree.changes"),
      activity ? () => activity.changingTaskIds(options.isViewed ?? (() => false)) : undefined,
    ),
    startLowDiskWatch(
      { listTasks: () => orch.listTasks(), readDisk, publish: (n) => bus.publish("notice.event", n), now: Date.now },
      options.lowDiskTickMs ?? DEFAULT_LOW_DISK_TICK_MS,
      () => hasSubscribersFor("notice.event"),
    ),
    startRemountWatch({
      listTasks: () => orch.listTasks(),
      remount: (id) => orch.remountWorkspace(id),
      publish: (n) => bus.publish("notice.event", n),
      heard: () => hasSubscribersFor("notice.event"),
      now: Date.now,
    }),
    startTranscriptActivityCollector(
      orch,
      runtime,
      bus,
      options.transcriptActivityTickMs ?? DEFAULT_TRANSCRIPT_ACTIVITY_TICK_MS,
      () => hasSubscribersFor("transcript.activity"),
    ),
    activity && tabsOf
      ? startDocWatch(
          { homeDir: options.homeDir, orch, runtime, tabsOf, liveSessions: () => activity.liveSessions() },
          options.docsTickMs,
        )
      : () => {},
    activity
      ? startContextUsageCollector(
          activity,
          orch,
          bus,
          runtime,
          options.contextUsageTickMs ?? DEFAULT_CONTEXT_USAGE_TICK_MS,
          () => hasSubscribersFor("usage.context"),
        )
      : () => {},
  ]
}

function startAutomationAndPrCollectors(
  orch: DaemonOrchestrator,
  runtime: DaemonRuntimeAdapter,
  bus: DaemonEventBus,
  hasSubscribersFor: (channel: ChannelName) => boolean,
  options: DaemonCollectorOptions,
  quotaUsage?: QuotaUsageCache,
  automations?: AutomationCollectorDeps,
  activity?: DaemonActivityRegistry,
  inbox?: CollectorInbox,
): Array<() => void | Promise<void>> {
  const invokeApi = runtime.invokeApi?.bind(runtime)
  const socketPath = automations?.socketPath
  const automationRunnerDeps = automations
    ? {
        store: automations.store,
        deliveries: automations.deliveryDeps.deliveries,
        orch,
        runtime,
        link: automations.link,
        ...(automations.mods ? { mods: automations.mods } : {}),
        ...(automations.inbox ? { inbox: automations.inbox } : {}),
        ...(automations.gates ? { gates: automations.gates } : {}),
        ...(automations.runnability ? { runnability: automations.runnability } : {}),
        ...(automations.dispatches ? { dispatches: automations.dispatches } : {}),
        ...(automations.stopping ? { stopping: automations.stopping } : {}),
      }
    : null
  const deliverySweepBootedAt = (automations?.deliveryDeps.now ?? Date.now)()

  return [
    startPrStatusPoller(
      orch,
      runtime,
      options.prStatusPollMs ?? DEFAULT_PR_STATUS_POLL_MS,
      () => hasSubscribersFor("task.snapshot"),
      undefined,
      () =>
        needsPrPoll(orch.listTasks()) ||
        hasPrEventRoutine(automations?.store.list() ?? []) ||
        (activity?.workingTaskIds().length ?? 0) > 0,
      undefined,
      makePrRefreshReader(),
      options.onPrSettled,
    ),
    startQuotaResumeRunner(
      orch,
      runtime,
      options.quotaResumeTickMs ?? DEFAULT_QUOTA_RESUME_TICK_MS,
      undefined,
      automations?.mods,
      automations?.runnability,
      automations?.deliveryDeps.deliveries.claims,
      inbox,
    ),
    automations
      ? startScheduledStartRunner(
          {
            orch,
            runtime,
            link: automations.link,
            ...(automations.pendingStarts ? { pending: automations.pendingStarts } : {}),
            ...(invokeApi && socketPath ? { invoke: (verb, params) => invokeApi(verb, params, socketPath) } : {}),
          },
          options.scheduledStartTickMs ?? DEFAULT_SCHEDULED_START_TICK_MS,
        )
      : async () => {},
    activity && options.autoFixTickMs !== 0
      ? startAutoFixRunner({ orch, runtime, activity, inbox }, options.autoFixTickMs ?? DEFAULT_AUTO_FIX_TICK_MS)
      : () => {},
    automationRunnerDeps
      ? startAutomationRunner(automationRunnerDeps, options.automationTickMs ?? DEFAULT_AUTOMATION_TICK_MS)
      : () => {},
    automationRunnerDeps ? startAutomationEventWatcher(orch, bus, automationRunnerDeps) : () => {},
    automationRunnerDeps && options.githubPollMs !== 0
      ? startGithubEventPoller(
          automationRunnerDeps,
          () => orch.listTasks(),
          options.githubPollMs,
          defaultGithubPollerIo(defaultGithubPollStatePath(options.homeDir)),
        )
      : async () => {},
    automations && activity
      ? startTicker({
          name: "delivery-sweep",
          tickMs: options.automationTickMs ?? DEFAULT_AUTOMATION_TICK_MS,
          run: () => sweepStalledDeliveries(automations.deliveryDeps, activity, deliverySweepBootedAt),
        })
      : () => {},
    quotaUsage
      ? startQuotaUsagePoller(
          quotaUsage,
          () => runtime.vendorsWithQuotaProbe(),
          () => hasSubscribersFor("usage.snapshot"),
          options.quotaUsageTickMs,
        )
      : () => {},
  ]
}

export function startDaemonCollectors(
  orch: DaemonOrchestrator,
  runtime: DaemonRuntimeAdapter,
  bus: DaemonEventBus,
  hasSubscribersFor: (channel: ChannelName) => boolean,
  options: DaemonCollectorOptions,
  quotaUsage?: QuotaUsageCache,
  automations?: AutomationCollectorDeps,
  activity?: DaemonActivityRegistry,
  inbox?: CollectorInbox,
): () => Promise<void> {
  const ownerOf: PtyOwnerResolver =
    options.ownerOf ?? ((taskId, tabId) => resolvePtyOwner(orch.listTasks(), taskId, tabId))
  void orch.settleRewinds?.()
  const stopUpdatePoller = startUpdatePoller(runtime, bus, options)
  const stoppers = [
    ...startActivityCollectors(orch, runtime, hasSubscribersFor, options, ownerOf, automations, activity, inbox),
    ...startWatcherAndTelemetryCollectors(orch, runtime, bus, hasSubscribersFor, options, activity),
    ...startAutomationAndPrCollectors(
      orch,
      runtime,
      bus,
      hasSubscribersFor,
      options,
      quotaUsage,
      automations,
      activity,
      inbox,
    ),
  ]

  return async () => {
    stopUpdatePoller()
    await Promise.allSettled(stoppers.map(async (stop) => stop()))
  }
}
