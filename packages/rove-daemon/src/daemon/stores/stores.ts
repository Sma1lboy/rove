import { hasFrozenPtySessions, listPtyHostSessions } from "../../client/pty-process.ts"
import { ProviderGatewayController } from "../../gateway/controller.ts"
import { McpServerController } from "../../mcp/controller.ts"
import { readActivityLiveness } from "../activity/activity-liveness.ts"
import { type ActivityLivenessProbe, DaemonActivityRegistry } from "../activity/activity-registry.ts"
import { AgentTurnsStore, defaultAgentTurnsPath } from "../activity/agent-turns-store.ts"
import { HeldReports } from "../activity/asks/held-reports.ts"
import { EngineEventLog } from "../activity/engine-events-log.ts"
import type { HookSpool } from "../activity/hook-spool.ts"
import { OpenTurns } from "../activity/open-turns.ts"
import { initAutomationsStore } from "../automations/automation-wiring.ts"
import type { AutomationsStore } from "../automations/automations-store.ts"
import { CheckpointQueue } from "../checkpoints/checkpoint-queue.ts"
import { snapshotTurn } from "../checkpoints/turn-snapshots.ts"
import type { DaemonOrchestrator } from "../contracts/contracts.ts"
import { logDaemonError, logDaemonInfo } from "../infra/crash-log.ts"
import {
  defaultAutoContinuePath,
  defaultDeliveriesPath,
  defaultDispatchesPath,
  defaultFarArchivesPath,
  defaultOpenTurnsPath,
  defaultParticipantsPath,
  defaultPtyHostPidPath,
  defaultRowTokensPath,
  defaultWorkflowRunsDir,
} from "../infra/paths.ts"
import { makeGhPrUrlRunner } from "../pr/pr-gh-runner.ts"
import { autoContinueEnabled } from "../quota/engine-lifecycle-config.ts"
import { QuotaUsageCache } from "../quota/quota-usage-cache.ts"
import type { DaemonEventBus } from "../runtime/event-bus.ts"
import type { DaemonRuntimeAdapter } from "../runtime/runtime.ts"
import { readPidFile } from "../runtime/socket-guard.ts"
import { startTicker } from "../runtime/ticker.ts"
import { Spaces } from "../spaces/spaces.ts"
import { AliasKeeper } from "../tasks/alias-keeper.ts"
import { AutoContinue } from "../tasks/auto-continue.ts"
import { FarArchiveRunner } from "../tasks/far-archive-runner.ts"
import { RowTokenStore } from "../tasks/row-tokens.ts"
import { TaskDeletionRunner } from "../tasks/task-deletion-runner.ts"
import { Workflows } from "../workflow/workflows.ts"
import { AttentionInboxStore, defaultAttentionInboxPath } from "./attention-inbox.ts"
import { DeliveriesStore } from "./deliveries-store.ts"
import { DispatchLedger } from "./dispatch-ledger.ts"
import { migrateEngineTabs } from "./engine-tab-migration.ts"
import { ownEngineTabs } from "./engine-tabs.ts"
import { GatesStore, defaultGatesStorePath } from "./gates-store.ts"
import { IssuesStore, defaultIssuesStorePath } from "./issues-store.ts"
import { NotesStore, defaultNotesStorePath } from "./notes-store.ts"
import { PagesStore, checkPageNotes, defaultPagesStorePath } from "./pages.ts"
import { Participants } from "./participants/participants.ts"
import { PendingStartsStore, defaultPendingStartsPath } from "./pending-starts-store.ts"
import { type TabsChangedPayload, TabsStore } from "./tabs-store.ts"
import { TaskOutcomesStore, defaultTaskOutcomesPath } from "./task-outcomes.ts"
import { WorkItemCache } from "./work-items.ts"

export interface DaemonStores {
  readonly gates: GatesStore
  readonly pages: PagesStore
  readonly activity: DaemonActivityRegistry
  readonly inbox: AttentionInboxStore
  readonly agentTurns: AgentTurnsStore
  readonly openTurns: OpenTurns
  readonly autoContinue: AutoContinue
  readonly heldReports: HeldReports
  readonly outcomes: TaskOutcomesStore
  readonly deletions: TaskDeletionRunner
  readonly farArchives: FarArchiveRunner
  readonly checkpoints: CheckpointQueue
  readonly issues: IssuesStore
  readonly notes: NotesStore
  readonly automations: AutomationsStore
  readonly deliveries: DeliveriesStore
  readonly workItems: WorkItemCache
  readonly quotaUsage: QuotaUsageCache
  readonly engineEvents: EngineEventLog
  readonly rowTokens: RowTokenStore
  readonly tabs: TabsStore
  readonly dispatches: DispatchLedger
  readonly aliases: AliasKeeper
  readonly pendingStarts: PendingStartsStore
  readonly participants: Participants
  readonly gateway: ProviderGatewayController
  readonly mcp: McpServerController
  readonly spaces: Spaces
  readonly workflows: Workflows
}

const PAGE_NOTES_TICK_MS = 60_000

async function initAttentionAndStateStores(
  orch: DaemonOrchestrator,
  runtime: DaemonRuntimeAdapter,
  bus: DaemonEventBus,
  homeDir: string | undefined,
) {
  const livenessAt: ActivityLivenessProbe = (taskId, vendor, transcriptPath) =>
    readActivityLiveness(orch, runtime, taskId, vendor, transcriptPath)
  const activity = new DaemonActivityRegistry(
    bus,
    undefined,
    undefined,
    livenessAt,
    (taskId) => orch.getTask(taskId) !== undefined,
  )
  const inbox = new AttentionInboxStore(
    defaultAttentionInboxPath(homeDir),
    bus,
    Date.now,
    runtime.engineSwitchTitle,
    runtime.routinePausedTitle,
  )
  await inbox.init().catch((err) => logDaemonError("attention-inbox-init", err))
  const gates = new GatesStore(defaultGatesStorePath(homeDir))
  inbox.setProjection(() => gates.inboxItems())
  inbox.setHidden((taskId) => orch.getTask(taskId)?.archived === true)
  gates.setOnChange(() => {
    bus.publish("gates", { gates: gates.active() })
    inbox.publish()
  })
  await gates.init().catch((err) => logDaemonError("gates-init", err))
  const pages = new PagesStore(defaultPagesStorePath(homeDir))
  await pages.init().catch((err) => logDaemonError("pages-init", err))
  startTicker({
    name: "page-notes",
    tickMs: PAGE_NOTES_TICK_MS,
    run: () =>
      checkPageNotes({
        pages,
        alive: (taskId) => orch.getTask(taskId) !== undefined,
        raise: (input) => gates.raise(input),
      }),
  })
  const agentTurns = new AgentTurnsStore(defaultAgentTurnsPath(homeDir))
  await agentTurns.init().catch((err) => logDaemonError("agent-turns-init", err))
  const outcomes = new TaskOutcomesStore(defaultTaskOutcomesPath(homeDir), {
    orch,
    turnsOf: (taskId) => agentTurns.list({ taskId, limit: Number.POSITIVE_INFINITY }),
    runtime,
    viewPr: makeGhPrUrlRunner(runtime.prStatus.classify, runtime.prStatus.viewFields),
  })
  await outcomes.init().catch((err) => logDaemonError("task-outcomes-init", err))
  const deliveries = new DeliveriesStore(defaultDeliveriesPath(homeDir))
  await deliveries.init().catch((err) => logDaemonError("deliveries-init", err))
  const rowTokens = new RowTokenStore(bus, Date.now, defaultRowTokensPath(homeDir))
  return { activity, inbox, gates, pages, agentTurns, outcomes, deliveries, rowTokens }
}

async function initTabsAndAliases(
  orch: DaemonOrchestrator,
  runtime: DaemonRuntimeAdapter,
  bus: DaemonEventBus,
  homeDir: string | undefined,
): Promise<{ tabs: TabsStore; aliases: AliasKeeper }> {
  const tabs = new TabsStore(runtime.tabsPersistence, bus)
  tabs.init()
  tabs.sweep((taskId) => orch.getTask(taskId) !== undefined, orch.listTasks().length > 0)
  const listIfTabbed = (taskId: string): void => {
    if (!orch.getTask(taskId)?.worktreeOnly || !tabs.get(taskId).state?.tabs.length) return
    orch.setWorktreeOnly(taskId, false).catch((err) => logDaemonError("worktree-only", err))
  }
  for (const task of orch.listTasks()) listIfTabbed(task.id)
  bus.onPublish((event) => {
    if (event.channel === "tabs.changed") listIfTabbed((event.payload as { taskId: string }).taskId)
  })
  await orch
    .settleProjectRows((taskId) => (tabs.get(taskId).state?.tabs.length ?? 0) > 0)
    .catch((err) => logDaemonError("project-rows", err))
  const aliases = new AliasKeeper({ orch, tabs })
  const tasks = orch.listTasks()
  if (tasks.some((t) => t.ptyAlias || ownEngineTabs(tabs.get(t.id).state?.tabs ?? []).length > 1)) {
    try {
      const listed = await listPtyHostSessions(homeDir)
      const sessions = listed?.length === 0 && (await hasFrozenPtySessions(homeDir)) ? null : listed
      await migrateEngineTabs({ orch, tabs }, sessions)
      if (sessions) await aliases.reconcile(sessions)
    } catch (err) {
      logDaemonError("tabs-migration", err)
    }
  }
  return { tabs, aliases }
}

async function initExternalControllers(
  runtime: DaemonRuntimeAdapter,
  homeDir: string | undefined,
  socketPath: string | undefined,
  onHoldChange?: () => void,
): Promise<{ gateway: ProviderGatewayController; mcp: McpServerController }> {
  const gateway = new ProviderGatewayController({
    loadConfig: () => runtime.loadProviderGatewayConfig?.(),
    log: (line) => logDaemonInfo("provider-gateway", line),
    logError: (err) => logDaemonError("provider-gateway", err),
  })
  await gateway.start()
  const mcp = new McpServerController({
    loadConfig: () => runtime.loadMcpConfig?.(),
    ...(runtime.handleMcpPayload && socketPath
      ? { handlePayload: (payload, mode) => runtime.handleMcpPayload!(payload, mode, socketPath) }
      : {}),
    homeDir,
    log: (line) => logDaemonInfo("mcp", line),
    logError: (err) => logDaemonError("mcp", err),
    onStateChange: onHoldChange,
  })
  await mcp.start()
  return { gateway, mcp }
}

export async function initDaemonStores(
  orch: DaemonOrchestrator,
  runtime: DaemonRuntimeAdapter,
  bus: DaemonEventBus,
  homeDir: string | undefined,
  onHoldChange?: () => void,
  socketPath?: string,
  hookSpool?: Pick<HookSpool, "drain">,
): Promise<DaemonStores> {
  const core = await initAttentionAndStateStores(orch, runtime, bus, homeDir)
  const { tabs, aliases } = await initTabsAndAliases(orch, runtime, bus, homeDir)
  const checkpoints = new CheckpointQueue()
  const autoContinue = new AutoContinue({
    path: defaultAutoContinuePath(homeDir),
    enabled: () => autoContinueEnabled(),
    items: () => core.inbox.snapshot(),
    hold: (key, at) => core.inbox.update(key, at, "hold"),
    resume: async (taskId, tabId) => {
      if (!runtime.invokeApi || !socketPath) return false
      const reply = await runtime.invokeApi("interrupted-resume", { "task-id": taskId, tab: tabId }, socketPath)
      return reply.ok && (reply.result as { resumed?: number } | undefined)?.resumed === 1
    },
  })
  const openTurns = new OpenTurns({
    onTurn: (edge) => {
      snapshotTurn(orch, checkpoints, edge)
      if (edge.kind === "end") autoContinue.finished(edge.taskId, edge.tabId)
    },
    path: defaultOpenTurnsPath(homeDir),
    hostPid: () => readPidFile(defaultPtyHostPidPath(homeDir)),
    hostGone: async () => (await listPtyHostSessions(homeDir))?.length === 0,
    resumable: (taskId, tabId) => {
      const task = orch.getTask(taskId)
      const listed = tabs.get(taskId).state?.tabs.some((tab) => tab.id === tabId)
      return !!task && !task.archived && !task.deletion && listed === true
    },
    onInterrupted: async (taskId, tabId, cut, at) => {
      const held = core.inbox.heldState(taskId, tabId)
      await core.inbox.recordInterrupted(taskId, tabId, autoContinue.plan(taskId, tabId, cut, held), at)
      autoContinue.wake()
    },
    drain: () => hookSpool?.drain() ?? Promise.resolve(),
    ownerOf: (taskId, tabId) => aliases.ownerOf(taskId, tabId),
  })
  core.inbox.setRestoresQuiet(() => autoContinue.enabled())
  await openTurns.init()
  await autoContinue.init()
  bus.onPublish((event) => {
    if (event.channel !== "tabs.changed") return
    const { taskId, state } = event.payload as TabsChangedPayload
    core.inbox
      .dropClosedTabs(taskId, new Set(state?.tabs.map((tab) => tab.id)))
      .catch((err) => logDaemonError("interrupted-tab-closed", err))
  })
  const recordOutcome = async (taskId: string) => {
    const task = orch.getTask(taskId)
    if (task) await core.outcomes.settleDeleted(task)
  }
  const clearTaskState = (taskId: string) =>
    core.gates
      .withdrawTask(taskId)
      .catch((err) => logDaemonError("gates-withdraw-task", err))
      .then(() => core.inbox.deleteTaskBestEffort(taskId))
      .finally(() => core.deliveries.deleteTaskBestEffort(taskId))
      .finally(() => recordOutcome(taskId).catch((err) => logDaemonError("task-outcomes-delete", err)))
      .finally(() => core.agentTurns.deleteTask(taskId).catch((err) => logDaemonError("agent-turns-delete", err)))
      .finally(() => openTurns.closeTask(taskId))
      .finally(() => core.activity.clearTask(taskId))
      .finally(() => core.rowTokens.clearTask(taskId))
      .finally(() => tabs.forget(taskId))
  const deletions = new TaskDeletionRunner(orch, runtime, clearTaskState, bus)
  const automations = await initAutomationsStore(homeDir)
  const pendingStarts = new PendingStartsStore(defaultPendingStartsPath(homeDir))
  await pendingStarts.init()
  const participants = new Participants({
    path: defaultParticipantsPath(homeDir),
    open: (taskId) => {
      const task = orch.getTask(taskId)
      return !!task && !task.archived && !task.deletion
    },
    changed: () => bus.publish("participants", { at: Date.now() }),
  })
  bus.onPublish((event) => {
    if (event.channel === "task.snapshot") participants.sweep()
  })
  const { gateway, mcp } = await initExternalControllers(runtime, homeDir, socketPath, onHoldChange)
  return {
    ...core,
    openTurns,
    autoContinue,
    heldReports: new HeldReports(),
    deletions,
    farArchives: new FarArchiveRunner({
      bus,
      path: defaultFarArchivesPath(homeDir),
      call: async (machine, verb, params) => {
        if (!runtime.farVerb) throw new Error("this daemon cannot reach other computers")
        return runtime.farVerb(machine, verb, params)
      },
    }),
    checkpoints,
    issues: new IssuesStore(defaultIssuesStorePath(homeDir)),
    notes: new NotesStore(defaultNotesStorePath(homeDir)),
    automations,
    workItems: new WorkItemCache(),
    quotaUsage: new QuotaUsageCache(runtime, bus),
    engineEvents: new EngineEventLog(),
    tabs,
    dispatches: new DispatchLedger(bus, undefined, defaultDispatchesPath(homeDir)),
    aliases,
    pendingStarts,
    participants,
    gateway,
    mcp,
    spaces: new Spaces({ ...(homeDir ? { homeDir } : {}), bus, tasks: () => orch.listTasks(), gates: core.gates }),
    workflows: new Workflows(defaultWorkflowRunsDir(homeDir)),
  }
}

export async function closeDaemonStores(stores: DaemonStores): Promise<void> {
  stores.heldReports.close()
  stores.participants.close()
  stores.activity.close()
  stores.rowTokens.close()
  stores.tabs.flush()
  await stores.spaces.close()
  await stores.farArchives.close()
  await stores.dispatches.close()
}
