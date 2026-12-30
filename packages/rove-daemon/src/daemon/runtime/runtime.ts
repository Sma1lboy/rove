import type { ApiEnvelope, ApiParams } from "@sma1lboy/rove-mod-sdk/contract"
import type { DaemonRpcClient } from "../../client/rpc.ts"
import type { AutomationEnvPolicy } from "../automations/automation-env.ts"
import type {
  AgentTurn,
  DaemonOrchestrator,
  DaemonTask,
  EngineActivityKind,
  EngineContextUsage,
  EngineQuotaOverlay,
  EngineQuotaUsage,
  UpdateInfo,
  VendorId,
  WorktreeChanges,
} from "../contracts/contracts.ts"
import type { WorkflowLimits } from "../contracts/workflow-contracts.ts"
import type { PtyScope, TeardownScope } from "../pty/pty-alias.ts"

export type ProjectUse = "asks" | "adopts" | "removes"

export type ProjectRow = Pick<DaemonTask, "kind" | "repo" | "gitRepo" | "worktreePath" | "extraRepos">

export interface EngineTabRef {
  readonly id: string
  readonly vendor?: string
  readonly sessionId?: string | null
}

export interface EngineTurnDetectorAdapter {
  latestActivity(worktreePath: string): Promise<{
    marker: { id: string; timestampMs: number } | null
    mtimeMs: number
  }>
  latestActivityInFile(transcriptPath: string): Promise<{
    marker: { id: string; timestampMs: number } | null
    mtimeMs: number
  } | null>
  supportsCompletionMarkers(): boolean
  toolCallOpen?(transcriptPath: string): Promise<boolean>
}

export type { PollCadenceConfig, PollScheduleState } from "./poll-scheduling.ts"

export interface SpacePressText {
  readonly question: string
  readonly run: string
  readonly decline: string
  readonly prompt: string
  readonly promptHidden: string
}

export interface DaemonRuntimeAdapter {
  readonly currentVersion: string
  readonly invocation: readonly string[]
  readonly tabsPersistence?: import("../stores/tabs-store.ts").TabsPersistence
  startMachineHub?(bus: Pick<import("./event-bus.ts").DaemonEventBus, "publish" | "onPublish" | "latest">): () => void
  startSandboxIdleWatch?(bus: Pick<import("./event-bus.ts").DaemonEventBus, "onPublish" | "latest">): () => void
  startAttachmentSweep?(log: (line: string) => void): () => void
  startWorktreePoolSweep?(log: (line: string) => void): () => void
  invokeApi?(
    verb: string,
    params: ApiParams,
    socketPath: string,
    route?: {
      readonly machine?: string
      readonly forwarded?: boolean
      readonly from?: string
      readonly cursorImages?: boolean
      readonly once?: string
      readonly signal?: AbortSignal
      readonly progress?: (batch: unknown) => Promise<void>
    },
  ): Promise<ApiEnvelope>
  farVerb?(machine: string, verb: string, params: ApiParams): Promise<ApiEnvelope>
  refuseFileOutside?(worktree: string, path: string): Promise<void>
  refuseUnknownProject?(tasks: readonly ProjectRow[], path: string, use: ProjectUse): Promise<void>
  botInfo?(
    id: string,
  ): { readonly name: string; readonly createdAt: string; readonly taskId?: string; readonly paused?: boolean } | null
  settleReminders?(socketPath: string): Promise<void>
  wakeBot?(taskId: string, tabId: string): Promise<boolean>
  reopenTab?(
    socketPath: string,
    taskId: string,
    tabId: string,
  ): Promise<"reopened" | "alive" | "closed" | "archived" | "failed">
  deliverToBot?(
    socketPath: string,
    bot: { readonly id: string; readonly createdAt: string },
    prompt: string,
    source: {
      readonly marker: string
      readonly tokenId: string
      readonly createdAt: string
      readonly sender: string
      readonly icon?: string
      readonly text: string
      readonly images: readonly string[]
    },
  ): Promise<{ readonly taskId: string }>
  openSandbox?(provider: string, onProgress: (line: string) => void, size?: string): Promise<string>
  ownSandbox?(alias: string, added: unknown): Promise<void>
  closeSandbox?(alias: string): Promise<void>
  cloneRepo?(
    url: string,
    dir: string,
    onProgress: (line: string) => void,
    signal: AbortSignal,
  ): Promise<{ readonly error?: string; readonly output?: string }>
  engineSwitchTitle?(name: string, engine: string, reason: "startup" | "quota" | "recovered"): string
  routinePausedTitle?(name: string, count: number): string
  spacePressText(press: { readonly name: string | null; readonly space: string; readonly job: string }): SpacePressText
  preferredDirectoryVendor?(): VendorId
  readonly defaultTaskVendor: VendorId
  readonly placeholderTaskTitle: string
  isTaskStatus(value: unknown): value is DaemonTask["status"]
  isEngineActivityKind(value: string): value is EngineActivityKind
  affectsActivityState(value: string): boolean
  hookReport?(record: import("../activity/hook-spool.ts").HookRecord): Record<string, unknown> | undefined
  foregroundEngines(pids: readonly number[]): Promise<ReadonlyMap<number, { vendor: VendorId; pid: number } | null>>
  titleTurnHint(vendor: VendorId, title: string, statusLost?: boolean): "working" | "rest" | null
  programStatusTurnOver?(app: string | undefined, msg: string | undefined): boolean
  requiresTaskSession?(vendor: VendorId): boolean
  matchLaunchedSession?(task: DaemonTask, vendor: VendorId): Promise<string | null> | undefined
  canResumeEngine?(vendor: VendorId | undefined): boolean
  commandsRunning?(task: DaemonTask, tabs: readonly EngineTabRef[]): Promise<boolean | "unknown">
  timersWaiting?(vendor: VendorId, sessionId: string, since: number): Promise<boolean>
  readTurnFailure?(
    vendor: VendorId | undefined,
    session: { readonly id?: string; readonly transcriptPath?: string },
  ): Promise<import("../contracts/contracts.ts").EngineActivityDetail | null> | undefined
  signInCommand?(vendor: VendorId | undefined, note: string): string | null
  screenAsks?(vendor: VendorId, key: string, homeDir?: string, announced?: boolean): Promise<boolean | null>
  lostByStopping?(task: DaemonTask, tab: EngineTabRef, key: string, homeDir?: string): Promise<string | null>
  sessionProtocol(vendor: VendorId | undefined): VendorId
  resolveProtocolUpgrade?(
    task: Pick<DaemonTask, "vendor" | "command">,
    evidence: { readonly walkVendor: VendorId | null; readonly title: string },
  ): { command: string; vendor: VendorId } | null
  readEngineTurns(vendor: VendorId, transcriptPath: string): Promise<readonly AgentTurn[]>
  sessionTranscript?(vendor: VendorId, sessionId: string, worktree: string): Promise<string | null>
  toolCallsNaming?(
    vendor: VendorId,
    sessionId: string,
    query: {
      readonly words: readonly string[]
      readonly cwd: string
      readonly activeSince: number
      readonly since: number
      readonly until: number
    },
  ): Promise<readonly { readonly at: number; readonly callId: string; readonly input: unknown }[]>
  toolCallEnd?(
    vendor: VendorId,
    sessionId: string,
    query: { readonly callId: string; readonly cwd: string },
  ): Promise<{ readonly at: number; readonly failed: boolean; readonly declined: boolean } | null>
  turnsUsd?(turns: readonly Pick<AgentTurn, "model" | "usage">[]): number | null
  checkLatestVersion(): Promise<UpdateInfo | null>
  latestTranscriptMtime(vendor: VendorId, worktreePath: string): Promise<number>
  deriveTitleFromSession(worktreePath: string, vendor: VendorId): Promise<string>
  deriveTitleFromSessionId(vendor: VendorId, sessionId: string): Promise<string>
  conversationTitle?(tab: import("../stores/tabs-ops.ts").TabRow, vendor: VendorId, rawTitle: string): string | null
  createEngineTurnDetector(vendor: VendorId): EngineTurnDetectorAdapter
  runWorktreeStatus(worktreePath: string, signal: AbortSignal, baseRef?: string): Promise<WorktreeChanges>
  readEngineContextUsage(vendor: VendorId, sessionId: string): Promise<EngineContextUsage | null>
  probeEngineContext?(vendor: VendorId, sessionId: string, taskId?: string): Promise<void>
  maybeAutoStart(orch: DaemonOrchestrator, taskId: string): Promise<string>
  listWorktreeProjects(network: boolean): Promise<unknown[]>
  listUnreadableWorktrees(repo: string): Promise<readonly string[]>
  removeWorktree(path: string, force: boolean): Promise<{ path: string; reason: string } | null>
  syncWorktreeWithBase(
    worktreePath: string,
    recordedBaseRef: string | undefined,
  ): Promise<{ baseRef: string; alreadyCurrent: boolean }>
  availableEngineIds(): Promise<readonly VendorId[]>
  engineDisplayName(vendor: VendorId): string
  roveApiInvocation(): string
  ensureTaskSession(link: DaemonRpcClient, taskId: string): Promise<{ session: string; worktreePath: string }>
  startTaskSessionWithPrompt(
    link: DaemonRpcClient,
    taskId: string,
    prompt: string,
    options?: {
      readonly newConversation?: boolean
      readonly resumedPrompt?: string
      readonly envPolicy?: AutomationEnvPolicy
    },
  ): Promise<{ started: boolean; error?: string; resumed?: boolean; atMenu?: true }>
  tearDownTaskSession(taskId: string, scope?: TeardownScope): Promise<void>
  stopTaskEngineTab(taskId: string, tabId: string, scope?: PtyScope): Promise<void>
  quotaEnabled?(vendor: VendorId): boolean
  quotaUsage(vendor: VendorId): Promise<EngineQuotaUsage | null>
  quotaOverlay?(): Promise<ReadonlyMap<string, EngineQuotaOverlay>>
  vendorsWithQuotaProbe(): readonly VendorId[]
  deliverPromptToLiveEngine(
    task: {
      readonly id: string
      readonly vendor?: VendorId
      readonly command?: string
      readonly worktreePath: string
      readonly scope?: PtyScope
    },
    prompt: string,
  ): Promise<boolean>
  deliverPromptToLiveEngineDetailed(
    task: {
      readonly standing?: boolean
      readonly id: string
      readonly vendor?: VendorId
      readonly command?: string
      readonly worktreePath: string
      readonly scope?: PtyScope
    },
    prompt: string,
  ): Promise<
    | { readonly outcome: "wrong-engine" }
    | { readonly outcome: "delivered"; readonly tabId: string }
    | { readonly outcome: "no-session" }
    | { readonly outcome: "awaiting-permission"; readonly error?: string }
    | { readonly outcome: "no-engine"; readonly tabId: string }
  >
  deliverPromptToLiveEngineTabDetailed(
    target: {
      readonly id: string
      readonly tabId: string
      readonly vendor?: VendorId
      readonly command?: string
      readonly worktreePath: string
      readonly scope?: PtyScope
      readonly once?: string
      readonly guarded?: boolean
      readonly hold?: () => "busy" | "awaiting-permission" | null
    },
    prompt: string,
  ): Promise<
    | { readonly outcome: "delivered"; readonly tabId: string }
    | { readonly outcome: "no-session" | "busy" | "draft" }
    | { readonly outcome: "awaiting-permission"; readonly error?: string; readonly needs?: string }
    | { readonly outcome: "no-engine"; readonly tabId: string }
  >
  takesParticipants?(vendor: VendorId | undefined): boolean
  skipsPrompts?(taskId: string, tabId: string, scope?: PtyScope): Promise<boolean>
  wantsDocNote?(target: { readonly taskId: string; readonly tabId: string; readonly engine?: string }): boolean
  buildCIPrompt(
    worktree: string,
    state: {
      readonly branch: string
      readonly prNumber?: number
      readonly checks: readonly unknown[]
      readonly totalFailing: number
    },
  ): Promise<string>
  getPersistedString(key: string): string | undefined
  setPersistedString(key: string, value: string): void
  getSavedRepos(): readonly string[]
  workflowLimits(): WorkflowLimits
  loadProviderGatewayConfig?(): unknown
  loadMcpConfig?(): unknown
  patchMcpConfig?(patch: import("../../mcp/types.ts").McpConfigurePatch): unknown
  handleMcpPayload?(
    payload: unknown,
    mode: import("../../mcp/types.ts").McpMode,
    socketPath: string,
  ): Promise<unknown | null>
  engineEntry(vendor: VendorId): { effortLevels?: readonly string[] }
  inheritedEffort?(
    from: { readonly vendor?: VendorId; readonly modelEffort?: string },
    engine: string,
  ): string | undefined
  prStatus: {
    viewFields: string
    mapView(view: unknown, at: string): NonNullable<DaemonTask["prStatus"]> | null
    sameStatus(a: DaemonTask["prStatus"] | null, b: DaemonTask["prStatus"] | null): boolean
    nextPoll(
      outcome: unknown,
      failures: number,
      now: number,
      config: unknown,
      random?: () => number,
    ): {
      nextAllowedAt: number
      failures: number
    }
    classify(signals: {
      spawnError?: boolean
      cwdMissing?: boolean
      timedOut?: boolean
      exitCode?: number | null
      stderr?: string
      parseError?: boolean
    }): { kind: "error"; error: string }
  }
}
