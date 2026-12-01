import {
  type ExternalStore,
  type ReadableState,
  createStateCell,
  mapReadableState,
} from "@sma1lboy/rove-core/lib/external-store.ts"
import type { Orchestrator, Unsubscribe } from "@sma1lboy/rove-core/orchestrator/core.ts"
import type { SpawnChildInput, SpawnChildResult } from "@sma1lboy/rove-core/orchestrator/spawn-child.ts"
import type { WorktreeResidue } from "@sma1lboy/rove-core/orchestrator/worktree/manager-remove.ts"
import type { Task, TaskId, TaskStatus, VendorId } from "@sma1lboy/rove-core/types/task.ts"
import type { AdoptableWorktree, WorktreeProject } from "@sma1lboy/rove-core/types/worktree.ts"
import { CURRENT_VERSION, type UpdateInfo } from "@sma1lboy/rove-core/version.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client"
import { logClient } from "@sma1lboy/rove-daemon/client/client-log"
import { ensureDaemonReachable, restartDaemon } from "@sma1lboy/rove-daemon/client/daemon-process"
import type { DaemonRpcClient } from "@sma1lboy/rove-daemon/client/rpc"
import type { TaskDeleteOptions } from "@sma1lboy/rove-daemon/daemon/child-contracts"
import type { RepoIssues } from "@sma1lboy/rove-daemon/daemon/issues-store"
import {
  type CellPixelSize,
  type ChannelName,
  type NoticeEventPayload,
  type SubscribeRole,
  type TabClosePayload,
  type TabOpenPayload,
  type TabRenamePayload,
  type UiPrefsPayload,
  type UiPromptPayload,
  isDaemonVersionStale,
} from "@sma1lboy/rove-daemon/daemon/protocol"
import type { ModPaneView } from "@sma1lboy/rove-daemon/plugins/mod-tree"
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
  type RecentTaskEvent,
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

export class RemoteOrchestrator {
  private readonly tasksAcc = createStateCell<Task[]>([], "orchestrator.tasks")
  private readonly activeTaskAcc = createStateCell<string | null>(null, "orchestrator.active-task")
  private readonly updateAcc = createStateCell<UpdateInfo | null>(null)
  private readonly daemonVersionAcc = createStateCell<string | null>(null)
  private readonly daemonRestartingAcc = createStateCell<boolean>(false)
  private readonly daemonStaleAcc = mapReadableState(this.daemonVersionAcc, (version) =>
    isDaemonVersionStale(version ?? undefined, CURRENT_VERSION),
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
  private readonly rawAcc = { state: createStateCell<unknown>(null), machines: createStateCell<unknown>(null) }
  private readonly keybindingsRevAcc = createStateCell<number | null>(null)
  private readonly connectionStateAcc = createStateCell<DaemonConnectionState>("online", "orchestrator.connection")
  private readonly staleInstallAcc = createStateCell<string | null>(null)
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
    })
    this.tabs = new TabsChannel(client)
    this.rowStatus = new RowStatusChannel(client)
    this.signals = {
      writeGraphics: options.graphicsOut ?? (this.role === "gui" ? writeGraphicsToStdout : () => {}),
      tasksAcc: this.tasksAcc,
      setTasks: this.tasksAcc.set,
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
      const spawnDaemon = this.role === "gui"
      logClient(
        "orch",
        spawnDaemon
          ? "daemon socket closed — starting silent spawning reconnect loop"
          : "daemon socket closed — starting non-spawning reconnect loop",
      )
      void this.reconnectLoop(spawnDaemon)
    })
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

  async manualReconnect(): Promise<void> {
    this.client.forceDisconnect()
    await this.reconnectLoop(true)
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

  async restartDaemon(): Promise<void> {
    await restartDaemon().catch(() => {})
  }

  readonly engineStateSignal = (): ReadableState<ReadonlyMap<string, TaskEngineState>> => this.engineStateAcc

  readonly engineTabStatesSignal = (): ReadableState<EngineTabStateMap> => this.engineTabStateAcc

  readonly attentionInboxSignal = (): ReadableState<readonly AttentionInboxItem[]> => this.attentionInboxAcc

  readonly gatesSignal = (): ReadableState<readonly ActiveGate[]> => this.gatesAcc

  readonly taskJobsSignal = (): ReadableState<ReadonlyMap<string, TaskJobState>> => this.taskJobsAcc

  readonly rowTokensSignal = (): ReadableState<RowTokenMap> => this.rowTokensAcc

  readonly modPanesSignal = (): ReadableState<readonly ModPaneView[]> => this.modPanesAcc

  readonly pressMod = (plugin: string, pane: string, key: string): Promise<unknown> =>
    this.client.request("mod.press", { plugin, pane, key })

  readonly submitMod = (plugin: string, pane: string, key: string, value: string): Promise<unknown> =>
    this.client.request("mod.submit", { plugin, pane, key, value })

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

  readonly rpc: DaemonRpcClient = { request: (name, payload) => this.client.request(name, payload) }

  replyTerminalTabClose = (requestId: string, closed: boolean): void =>
    writes.replyTabCloseOp(this.client, requestId, closed)

  readonly uiPromptStore = (): ExternalStore<UiPromptPayload | null> => this.uiPromptAcc

  readonly replyPrompt = (promptId: string, value?: string): void => writes.replyPromptOp(this.client, promptId, value)

  readonly engineLifecycleSignal = (): ReadableState<EngineLifecycleMap> => this.engineLifecycleAcc

  recentTaskEvents(id: TaskId | string): Promise<{ events: readonly RecentTaskEvent[] }> {
    return writes.recentTaskEventsOp(this.client, id)
  }

  readonly reportUiEvent = (kind: string, taskId?: string, detail?: Record<string, unknown>): void =>
    writes.reportUiEventOp(this.client, kind, taskId, detail)

  readonly reportScreenInput = async (taskId: string, tabId: string, blocked: boolean): Promise<void> => {
    await this.client.request("engine.reportEvent", { source: "screen", taskId, tabId, blocked })
  }

  readonly reportEngineInterrupt = (taskId: TaskId | string, tabId: string): void =>
    writes.reportEngineInterruptOp(this.client, String(taskId), tabId)

  readonly uiPrefsSignal = (): ReadableState<UiPrefsPayload | null> => this.uiPrefsAcc
  readonly uiPrefsStore = (): ExternalStore<UiPrefsPayload | null> => this.uiPrefsAcc
  readonly rawChannelSignal = (name: "state" | "machines"): ReadableState<unknown> => this.rawAcc[name]
  readonly keybindingsRevSignal = (): ReadableState<number | null> => this.keybindingsRevAcc
  readonly keybindingsRevStore = (): ExternalStore<number | null> => this.keybindingsRevAcc

  readonly listTasks = (): Task[] => this.tasksAcc()

  readonly getTask = (id: TaskId | string): Task | undefined => this.tasksAcc().find((task) => task.id === id)

  subscribeTasks(listener: (snapshot: readonly Task[]) => void): Unsubscribe {
    return subscribeTasksOp(this.tasksAcc, listener)
  }

  createTask = (input: Parameters<typeof writes.createTaskOp>[1]): Promise<Task> =>
    writes.createTaskOp(this.client, input)
  ensureProject = (repo: string): Promise<string> => writes.ensureProjectOp(this.client, repo)
  openDirectoryTask = (input: Parameters<typeof writes.openDirectoryTaskOp>[1]): Promise<Task> =>
    writes.openDirectoryTaskOp(this.client, input)
  moveTaskToProject: Orchestrator["moveTaskToProject"] = (id, repo) => writes.moveTaskToProjectOp(this.client, id, repo)
  ensureWorktree = (id: TaskId | string): Promise<string> => writes.ensureWorktreeOp(this.client, id)
  forgetProject = (repo: string): Promise<void> => writes.forgetProjectOp(this.client, repo)
  setTitle = (id: TaskId | string, title: string): Promise<void> => writes.setTitleOp(this.client, id, title)
  setBranch = (id: TaskId | string, branch: string): Promise<void> => writes.setBranchOp(this.client, id, branch)
  setVendor = (id: TaskId | string, vendor: VendorId, effort?: string, model?: string): Promise<void> =>
    writes.setVendorOp(this.client, id, vendor, effort, model)
  setCommand = (id: TaskId | string, command: string, vendor?: VendorId): Promise<void> =>
    writes.setCommandOp(this.client, id, command, vendor)
  setPinned = (id: TaskId | string, pinned?: boolean): Promise<void> => writes.setPinnedOp(this.client, id, pinned)
  archiveTask = (id: TaskId | string, archived: boolean, force?: boolean, promote?: boolean): Promise<void> =>
    writes.archiveTaskOp(this.client, id, archived, { force, promote })
  moveTask = (id: TaskId | string, delta: -1 | 1): Promise<void> => writes.moveTaskOp(this.client, id, delta)
  moveProject = (from: string, to: string, at: "before" | "after") => writes.moveProjectOp(this.client, from, to, at)
  setStatus = (id: TaskId | string, status: TaskStatus): Promise<void> => writes.setStatusOp(this.client, id, status)
  setPrompt = (id: TaskId | string, prompt: string): Promise<void> => writes.setPromptOp(this.client, id, prompt)
  deleteTask = (id: TaskId | string, opts?: TaskDeleteOptions): Promise<writes.TaskDeleteReply> =>
    writes.deleteTaskOp(this.client, id, opts)
  spawnChildTask = (input: SpawnChildInput): Promise<SpawnChildResult> => writes.spawnChildTaskOp(this.client, input)
  dismissAttention = (
    taskId: TaskId | string,
    tabId: string | null,
    at: number,
    deliveryId?: string,
  ): Promise<boolean> => writes.dismissAttentionOp(this.client, taskId, tabId, at, deliveryId)
  dismissRoutineAttention = (automationId: string): Promise<boolean> =>
    writes.dismissRoutineAttentionOp(this.client, automationId)
  markAttentionRead = (taskId: TaskId | string, tabId: string | null, at: number): Promise<boolean> =>
    writes.markAttentionReadOp(this.client, taskId, tabId, at)
  answerGate = (gateId: string, answer: writes.GateAnswer) => writes.answerGateOp(this.client, gateId, answer)
  withdrawGate = (gateId: string): Promise<void> => writes.withdrawGateOp(this.client, gateId)

  landPreflight(id: TaskId | string): ReturnType<typeof writes.landPreflightOp> {
    return writes.landPreflightOp(this.client, id)
  }

  landTask(id: TaskId | string, opts?: Parameters<typeof writes.landTaskOp>[2]): ReturnType<typeof writes.landTaskOp> {
    return writes.landTaskOp(this.client, id, opts)
  }

  discoverAdoptableWorktrees = (repo: string): Promise<readonly AdoptableWorktree[]> =>
    writes.discoverAdoptableWorktreesOp(this.client, repo)
  legacyAdoptedTasks = (): Promise<readonly Task[]> => legacyAdoptedTasksOp(this.client)

  adoptWorktree(input: Parameters<typeof writes.adoptWorktreeOp>[1]): Promise<Task> {
    return writes.adoptWorktreeOp(this.client, input)
  }

  listWorktrees(opts?: { network?: boolean }): Promise<readonly WorktreeProject[]> {
    return writes.listWorktreesOp(this.client, opts)
  }

  listIssues(repoRoot: string): Promise<RepoIssues> {
    return writes.listIssuesOp(this.client, repoRoot)
  }

  listIssueRepos(): Promise<readonly string[]> {
    return writes.listIssueReposOp(this.client)
  }

  mutateIssue(repoRoot: string, op: unknown): Promise<RepoIssues> {
    return writes.mutateIssueOp(this.client, repoRoot, op)
  }

  listAutomations = () => writes.listAutomationsOp(this.client)
  createAutomation = (i: Parameters<typeof writes.createAutomationOp>[1]) => writes.createAutomationOp(this.client, i)
  automationRuns = (id: string) => writes.automationRunsOp(this.client, id)
  setAutomationEnabled = (id: string, on: boolean) => writes.setAutomationEnabledOp(this.client, id, on)
  runAutomationNow = (id: string) => writes.runAutomationNowOp(this.client, id)
  deleteAutomation = (id: string) => writes.deleteAutomationOp(this.client, id)
  listWorkItems = (a: Parameters<typeof writes.listWorkItemsOp>[1]) => writes.listWorkItemsOp(this.client, a)
  listFieldNotes = (repo: string) => writes.listFieldNotesOp(this.client, repo)

  deleteFieldNote = (repo: string, id: number) => writes.deleteFieldNoteOp(this.client, repo, id)
  failingChecks = (taskId: string) => writes.failingChecksOp(this.client, taskId)
  rerunFailedChecks = (taskId: string) => writes.rerunFailedChecksOp(this.client, taskId)
  syncBase = (taskId: string) => writes.syncBaseOp(this.client, taskId)
  startWorkItem = (a: Parameters<typeof writes.startWorkItemOp>[1]) => writes.startWorkItemOp(this.client, a)

  removeWorktree(path: string, force?: boolean): Promise<WorktreeResidue | null> {
    return writes.removeWorktreeOp(this.client, path, force)
  }

  setActiveTask(id: TaskId | string | null): Promise<void> {
    return writes.setActiveTaskOp(this.client, id)
  }
}
