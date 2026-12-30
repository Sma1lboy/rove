import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { taskPrompt } from "@sma1lboy/rove-core/client/daemon-session.ts"
import {
  type ExternalStore,
  type ReadableState,
  createStateCell,
  mapReadableState,
} from "@sma1lboy/rove-core/lib/node/external-store.ts"
import type { Orchestrator, Unsubscribe } from "@sma1lboy/rove-core/orchestrator/core.ts"
import type { Task, TaskId } from "@sma1lboy/rove-core/types/task.ts"
import { CURRENT_VERSION, type UpdateInfo } from "@sma1lboy/rove-core/version.ts"
import { ensureDaemonReachable } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import { type DaemonRestart, restartDaemon } from "@sma1lboy/rove-daemon/client/daemon-restart.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import {
  type CellPixelSize,
  type ChannelName,
  type DaemonRequestName,
  type NoticeEventPayload,
  type SerializedTask,
  type SubscribeRole,
  type TabClosePayload,
  type TabOpenPayload,
  type TabRenamePayload,
  type UiPrefsPayload,
  type UiPromptPayload,
  isClientBehind,
} from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { ModPaneView } from "@sma1lboy/rove-daemon/mods/mod-tree.ts"
import { performInit, singleFlightReconnect } from "./remote-orchestrator-connect.ts"
import { handleOrchestratorEvent, writeGraphicsToStdout } from "./remote-orchestrator-events.ts"
import {
  type ActiveGate,
  type AttentionInboxItem,
  type ContextUsageMap,
  type DaemonConnectionState,
  type EngineLifecycleMap,
  type EngineTabStateMap,
  type OrchestratorSignals,
  type RemoteOrchestratorOptions,
  type RowTokenMap,
  type TabAddSignal,
  type TaskEngineState,
  type TaskJobState,
  type TranscriptActivityMap,
  type UsageSnapshotMap,
  type WorktreeChangesMap,
  shouldLogReconnectAttempt,
} from "./remote-orchestrator-payloads.ts"
import { legacyAdoptedTasksOp, subscribeTasksOp } from "./remote-orchestrator-reads.ts"
import { RowStatusChannel } from "./remote-orchestrator-row-status.ts"
import { TabsChannel } from "./remote-orchestrator-tabs.ts"
import { TaskWire } from "./remote-orchestrator-tasks.ts"
import * as writes from "./remote-orchestrator-writes.ts"

export type {
  ActiveGate,
  AttentionInboxItem,
  DaemonConnectionState,
  EngineLifecycleMap,
  EngineTabStateMap,
  RecentTaskEvent,
  RemoteOrchestratorOptions,
  RowToken,
  RowTokenMap,
  TaskEngineState,
  TaskJobState,
  TranscriptActivityMap,
  UsageSnapshotMap,
  WorktreeChangesMap,
} from "./remote-orchestrator-payloads.ts"
export { liveRowTokens } from "./remote-orchestrator-payloads.ts"

export type RoveOrchestrator = Orchestrator | RemoteOrchestrator

export type FarRequest = (name: DaemonRequestName, payload: unknown) => Promise<unknown> | undefined

export class RemoteOrchestrator {
  private taskClient: RoveDaemonClient
  private readonly tasksAcc = createStateCell<Task[]>([], "orchestrator.tasks")
  private readonly taskWire = new TaskWire(this.tasksAcc.set, () =>
    this.client.request<{ tasks?: SerializedTask[]; seq?: number }>("task.list", {
      published: true,
      taskPrompts: this.expectForeignHome,
    }),
  )
  private readonly activeTaskAcc = createStateCell<string | null>(null, "orchestrator.active-task")
  private readonly updateAcc = createStateCell<UpdateInfo | null>(null)
  private readonly daemonVersionAcc = createStateCell<string | null>(null)
  private readonly daemonRestartingAcc = createStateCell<boolean>(false)
  private readonly daemonStaleAcc = mapReadableState(this.daemonVersionAcc, (version) =>
    isClientBehind(version ?? undefined, CURRENT_VERSION),
  )
  private readonly engineStateAcc = createStateCell<ReadonlyMap<string, TaskEngineState>>(new Map())
  private readonly engineTabStateAcc = createStateCell<EngineTabStateMap>(new Map())
  private readonly attentionInboxAcc = createStateCell<readonly AttentionInboxItem[]>([])
  private readonly gatesAcc = createStateCell<readonly ActiveGate[]>([])
  private readonly taskJobsAcc = createStateCell<ReadonlyMap<string, TaskJobState>>(new Map())
  private readonly rowTokensAcc = createStateCell<RowTokenMap>(new Map())
  private readonly modPanesAcc = createStateCell<readonly ModPaneView[]>([])
  private readonly worktreeChangesAcc = createStateCell<WorktreeChangesMap | null>(null)
  private readonly usageSnapshotAcc = createStateCell<UsageSnapshotMap | null>(null)
  private readonly contextUsageAcc = createStateCell<ContextUsageMap | null>(null)
  private readonly transcriptActivityAcc = createStateCell<TranscriptActivityMap | null>(null)
  private readonly noticeAcc = createStateCell<NoticeEventPayload | null>(null)
  private readonly tabOpenAcc = createStateCell<TabOpenPayload | null>(null)
  private readonly tabCloseAcc = createStateCell<TabClosePayload | null>(null)
  private readonly tabRenameAcc = createStateCell<TabRenamePayload | null>(null)
  private readonly tabAddAcc = createStateCell<TabAddSignal | null>(null)
  readonly tabs: TabsChannel
  readonly rowStatus: RowStatusChannel
  private readonly uiPromptAcc = createStateCell<UiPromptPayload | null>(null)
  private readonly engineLifecycleAcc = createStateCell<EngineLifecycleMap>(new Map())
  private readonly uiPrefsAcc = createStateCell<UiPrefsPayload | null>(null)
  private readonly rawAcc = {
    state: createStateCell<unknown>(null),
    machines: createStateCell<unknown>(null),
    connectors: createStateCell<unknown>(null),
    spaces: createStateCell<unknown>(null),
  }
  private readonly keybindingsRevAcc = createStateCell<number | null>(null)
  private readonly connectionStateAcc = createStateCell<DaemonConnectionState>("online", "orchestrator.connection")
  private readonly staleInstallAcc = createStateCell<string | null>(null)
  private readonly unresponsiveAcc = createStateCell<string | null>(null)
  private readonly ensureReachable: () => Promise<unknown>
  private readonly role: SubscribeRole
  private readonly cellPixelSize: CellPixelSize | null
  private readonly channels?: readonly ChannelName[]
  private readonly subscribesTasks: boolean
  private readonly expectForeignHome: boolean
  private readonly onPeerIdentity: RemoteOrchestratorOptions["onPeerIdentity"]
  private readonly reconnectLoop: (spawnDaemon: boolean) => Promise<void>
  private readonly signals: OrchestratorSignals

  constructor(
    private readonly client: RoveDaemonClient,
    options: RemoteOrchestratorOptions = {},
  ) {
    this.taskClient = client
    this.ensureReachable = options.ensureReachable ?? ensureDaemonReachable
    this.role = options.role ?? "pane"
    this.cellPixelSize = options.cellPixelSize ?? null
    this.channels = options.channels
    this.subscribesTasks = !options.channels || options.channels.includes("task.snapshot")
    this.expectForeignHome = options.expectForeignHome === true
    this.onPeerIdentity = options.onPeerIdentity
    this.reconnectLoop = singleFlightReconnect({
      isDisposed: () => client.isDisposed,
      ensureReachable: this.ensureReachable,
      init: () => this.init(),
      shouldLogAttempt: shouldLogReconnectAttempt,
      onFatal: (err) => this.staleInstallAcc.set(err instanceof Error ? err.message : String(err)),
      onUnresponsive: this.unresponsiveAcc.set,
      maxDelayMs: options.reconnectMaxDelayMs,
    })
    this.tabs = new TabsChannel(client)
    this.rowStatus = new RowStatusChannel(client)
    this.signals = {
      writeGraphics: options.graphicsOut ?? (this.role === "gui" ? writeGraphicsToStdout : () => {}),
      tasksAcc: this.tasksAcc,
      setTasks: this.tasksAcc.set,
      taskWire: this.taskWire,
      setActiveTaskSig: this.activeTaskAcc.set,
      setUpdateSig: this.updateAcc.set,
      setDaemonVersionSig: this.daemonVersionAcc.set,
      setDaemonRestartingSig: this.daemonRestartingAcc.set,
      engineStateAcc: this.engineStateAcc,
      setEngineStateSig: this.engineStateAcc.set,
      engineTabStateAcc: this.engineTabStateAcc,
      setEngineTabStateSig: this.engineTabStateAcc.set,
      setAttentionInboxSig: this.attentionInboxAcc.set,
      setGatesSig: this.gatesAcc.set,
      taskJobsAcc: this.taskJobsAcc,
      setTaskJobsSig: this.taskJobsAcc.set,
      rowTokensAcc: this.rowTokensAcc,
      setRowTokensSig: this.rowTokensAcc.set,
      modPanesAcc: this.modPanesAcc,
      setModPanesSig: this.modPanesAcc.set,
      worktreeChangesAcc: this.worktreeChangesAcc,
      setWorktreeChangesSig: this.worktreeChangesAcc.set,
      usageSnapshotAcc: this.usageSnapshotAcc,
      setUsageSnapshotSig: this.usageSnapshotAcc.set,
      contextUsageAcc: this.contextUsageAcc,
      setContextUsageSig: this.contextUsageAcc.set,
      transcriptActivityAcc: this.transcriptActivityAcc,
      setTranscriptActivitySig: this.transcriptActivityAcc.set,
      setNoticeSig: this.noticeAcc.set,
      setTabOpenSig: this.tabOpenAcc.set,
      setTabCloseSig: this.tabCloseAcc.set,
      setTabRenameSig: this.tabRenameAcc.set,
      setTabAddSig: this.tabAddAcc.set,
      emitTabsChanged: this.tabs.emit,
      emitRowStatus: this.rowStatus.emit,
      setUiPromptSig: this.uiPromptAcc.set,
      engineLifecycleAcc: this.engineLifecycleAcc,
      setEngineLifecycleSig: this.engineLifecycleAcc.set,
      setUiPrefsSig: this.uiPrefsAcc.set,
      setRawSig: (name, payload) => this.rawAcc[name].set(payload),
      setKeybindingsRevSig: this.keybindingsRevAcc.set,
      setConnectionState: this.connectionStateAcc.set,
    }
    this.client.on("*", (frame) => handleOrchestratorEvent(frame.name, frame.payload, this.signals))
    this.client.onLifecycle("close", () => {
      this.connectionStateAcc.set("disconnected")
      this.engineStateAcc.set(new Map())
      this.engineTabStateAcc.set(new Map())
      this.engineLifecycleAcc.set(new Map())
      this.rawAcc.machines.set(null)
      this.rawAcc.connectors.set(null)
      void this.reconnectLoop(this.role === "gui")
    })
  }

  private bind<A extends unknown[], R>(fn: (client: RoveDaemonClient, ...args: A) => R): (...args: A) => R {
    return (...args) => fn(this.taskClient, ...args)
  }

  sendFarTasksWith(far: FarRequest): void {
    const request = (name: DaemonRequestName, payload?: unknown) =>
      far(name, payload) ?? this.client.request(name, payload)
    this.taskClient = Object.create(this.client, { request: { value: request } }) as RoveDaemonClient
  }

  writeGraphics(data: Buffer): void {
    this.signals.writeGraphics(data)
  }

  async init(): Promise<void> {
    await performInit(
      this.client,
      {
        role: this.role,
        cellPixelSize: this.cellPixelSize,
        channels: this.channels,
        subscribesTasks: this.subscribesTasks,
        expectForeignHome: this.expectForeignHome,
        onPeerIdentity: this.onPeerIdentity,
      },
      this.signals,
    )
  }

  connectionStateSignal(): ReadableState<DaemonConnectionState> {
    return this.connectionStateAcc
  }

  staleInstallSignal(): ReadableState<string | null> {
    return this.staleInstallAcc
  }

  unresponsiveDaemonSignal(): ReadableState<string | null> {
    return this.unresponsiveAcc
  }

  dispose(): void {
    this.client.close()
  }

  readonly tasksSignal = (): ReadableState<Task[]> => this.tasksAcc
  readonly activeTaskSignal = (): ReadableState<string | null> => this.activeTaskAcc
  readonly updateSignal = (): ReadableState<UpdateInfo | null> => this.updateAcc
  readonly daemonVersionSignal = (): ReadableState<string | null> => this.daemonVersionAcc
  readonly daemonStaleSignal = (): ReadableState<boolean> => this.daemonStaleAcc
  readonly daemonRestartingSignal = (): ReadableState<boolean> => this.daemonRestartingAcc
  readonly engineStateSignal = (): ReadableState<ReadonlyMap<string, TaskEngineState>> => this.engineStateAcc
  readonly engineTabStatesSignal = (): ReadableState<EngineTabStateMap> => this.engineTabStateAcc
  readonly attentionInboxSignal = (): ReadableState<readonly AttentionInboxItem[]> => this.attentionInboxAcc
  readonly gatesSignal = (): ReadableState<readonly ActiveGate[]> => this.gatesAcc
  readonly taskJobsSignal = (): ReadableState<ReadonlyMap<string, TaskJobState>> => this.taskJobsAcc
  readonly rowTokensSignal = (): ReadableState<RowTokenMap> => this.rowTokensAcc
  readonly modPanesSignal = (): ReadableState<readonly ModPaneView[]> => this.modPanesAcc
  readonly worktreeChangesSignal = (): ReadableState<WorktreeChangesMap | null> => this.worktreeChangesAcc
  readonly usageSnapshotSignal = (): ReadableState<UsageSnapshotMap | null> => this.usageSnapshotAcc
  readonly contextUsageSignal = (): ReadableState<ContextUsageMap | null> => this.contextUsageAcc
  readonly transcriptActivitySignal = (): ReadableState<TranscriptActivityMap | null> => this.transcriptActivityAcc
  readonly transcriptActivityStore = (): ExternalStore<TranscriptActivityMap | null> => this.transcriptActivityAcc
  readonly noticeStore = (): ExternalStore<NoticeEventPayload | null> => this.noticeAcc
  readonly tabOpenStore = (): ExternalStore<TabOpenPayload | null> => this.tabOpenAcc
  readonly tabCloseStore = (): ExternalStore<TabClosePayload | null> => this.tabCloseAcc
  readonly tabRenameStore = (): ExternalStore<TabRenamePayload | null> => this.tabRenameAcc
  readonly tabAddStore = (): ExternalStore<TabAddSignal | null> => this.tabAddAcc
  readonly uiPromptStore = (): ExternalStore<UiPromptPayload | null> => this.uiPromptAcc
  readonly engineLifecycleSignal = (): ReadableState<EngineLifecycleMap> => this.engineLifecycleAcc
  readonly uiPrefsSignal = (): ReadableState<UiPrefsPayload | null> => this.uiPrefsAcc
  readonly uiPrefsStore = (): ExternalStore<UiPrefsPayload | null> => this.uiPrefsAcc
  readonly rawChannelSignal = (name: keyof typeof this.rawAcc): ReadableState<unknown> => this.rawAcc[name]
  readonly keybindingsRevSignal = (): ReadableState<number | null> => this.keybindingsRevAcc
  readonly keybindingsRevStore = (): ExternalStore<number | null> => this.keybindingsRevAcc

  readonly rpc: DaemonRpc = {
    request: (name, payload) => this.client.request(name, payload),
    subscribe: (opts) => this.client.subscribe(opts),
    onChannel: (channel, handler) => this.client.onChannel(channel, handler),
  }

  readonly restartDaemon = (): Promise<DaemonRestart> => restartDaemon()

  readonly pressMod = (mod: string, pane: string, key: string): Promise<unknown> =>
    this.client.request("mod.press", { plugin: mod, pane, key })
  readonly submitMod = (mod: string, pane: string, key: string, value: string): Promise<unknown> =>
    this.client.request("mod.submit", { plugin: mod, pane, key, value })
  readonly reportScreenInput = async (taskId: string, tabId: string, blocked: boolean): Promise<void> => {
    await this.client.request("engine.reportEvent", { source: "screen", taskId, tabId, blocked })
  }

  readonly listTasks = (): Task[] => this.tasksAcc()
  readonly serializedTasks = (): readonly SerializedTask[] => this.taskWire.rows
  readonly getTask = (id: TaskId | string): Task | undefined => this.tasksAcc().find((task) => task.id === id)

  readonly taskPrompt = (id: TaskId | string): Promise<string | undefined> => taskPrompt(this.taskClient, String(id))

  subscribeTasks(listener: (snapshot: readonly Task[]) => void): Unsubscribe {
    return subscribeTasksOp(this.tasksAcc, listener)
  }

  readonly replyTerminalTabClose = this.bind(writes.replyTabCloseOp)
  readonly replyPrompt = this.bind(writes.replyPromptOp)
  readonly recentTaskEvents = this.bind(writes.recentTaskEventsOp)
  readonly reportUiEvent = this.bind(writes.reportUiEventOp)
  readonly reportEngineInterrupt = this.bind(writes.reportEngineInterruptOp)
  readonly createTask = this.bind(writes.createTaskOp)
  readonly ensureProject = this.bind(writes.ensureProjectOp)
  readonly openDirectoryTask = this.bind(writes.openDirectoryTaskOp)
  readonly moveTaskToProject: Orchestrator["moveTaskToProject"] = this.bind(writes.moveTaskToProjectOp)
  readonly setParent = this.bind(writes.setParentOp)
  readonly ensureWorktree = this.bind(writes.ensureWorktreeOp)
  readonly forgetProject = this.bind(writes.forgetProjectOp)
  readonly setTitle = this.bind(writes.setTitleOp)
  readonly setBranch = this.bind(writes.setBranchOp)
  readonly setVendor = this.bind(writes.setVendorOp)
  readonly setCommand = this.bind(writes.setCommandOp)
  readonly setPinned = this.bind(writes.setPinnedOp)
  readonly archiveTask = this.bind(writes.archiveTaskOp)
  readonly archivePreflight = this.bind(writes.archivePreflightOp)
  readonly moveTask = this.bind(writes.moveTaskOp)
  readonly moveProject = this.bind(writes.moveProjectOp)
  readonly setStatus = this.bind(writes.setStatusOp)
  readonly setPrompt = this.bind(writes.setPromptOp)
  readonly deleteTask = this.bind(writes.deleteTaskOp)
  readonly spawnChildTask = this.bind(writes.spawnChildTaskOp)
  readonly dismissAttention = this.bind(writes.dismissAttentionOp)
  readonly dismissRoutineAttention = this.bind(writes.dismissRoutineAttentionOp)
  readonly updateAttention = this.bind(writes.updateAttentionOp)
  readonly markAttentionRead = this.bind(writes.markAttentionReadOp)
  readonly answerGate = this.bind(writes.answerGateOp)
  readonly resendGate = this.bind(writes.resendGateOp)
  readonly skipGate = this.bind(writes.skipGateOp)
  readonly landPreflight = this.bind(writes.landPreflightOp)
  readonly landTask = this.bind(writes.landTaskOp)
  readonly discoverAdoptableWorktrees = this.bind(writes.discoverAdoptableWorktreesOp)
  readonly legacyAdoptedTasks = this.bind(legacyAdoptedTasksOp)
  readonly adoptWorktree = this.bind(writes.adoptWorktreeOp)
  readonly listWorktrees = this.bind(writes.listWorktreesOp)
  readonly listIssues = this.bind(writes.listIssuesOp)
  readonly listIssueRepos = this.bind(writes.listIssueReposOp)
  readonly mutateIssue = this.bind(writes.mutateIssueOp)
  readonly listAutomations = this.bind(writes.listAutomationsOp)
  readonly createAutomation = this.bind(writes.createAutomationOp)
  readonly automationRuns = this.bind(writes.automationRunsOp)
  readonly setAutomationEnabled = this.bind(writes.setAutomationEnabledOp)
  readonly runAutomationNow = this.bind(writes.runAutomationNowOp)
  readonly deleteAutomation = this.bind(writes.deleteAutomationOp)
  readonly listWorkItems = this.bind(writes.listWorkItemsOp)
  readonly listFieldNotes = this.bind(writes.listFieldNotesOp)
  readonly deleteFieldNote = this.bind(writes.deleteFieldNoteOp)
  readonly failingChecks = this.bind(writes.failingChecksOp)
  readonly rerunFailedChecks = this.bind(writes.rerunFailedChecksOp)
  readonly syncBase = this.bind(writes.syncBaseOp)
  readonly startWorkItem = this.bind(writes.startWorkItemOp)
  readonly removeWorktree = this.bind(writes.removeWorktreeOp)
  readonly setActiveTask = this.bind(writes.setActiveTaskOp)
}
