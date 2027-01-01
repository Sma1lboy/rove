import type { AutoFixState } from "../../auto-fix-ci.ts"
import type { ObservedLanguage } from "../../prompts/observed-language.ts"
import type { TaskTodo, TodoOp } from "../../task-notes.ts"
import type { TaskWorkspace } from "../../workspace.ts"
import type { TaskRoutineLink } from "../automations/automation-contracts.ts"
import type { CheckpointOrchestrator } from "./checkpoint-contracts.ts"
import type {
  CheckpointsLeft,
  LostWork,
  MigratedChildInput,
  SpawnChildInput,
  SpawnChildResult,
  TaskDeleteOptions,
} from "./child-contracts.ts"
import type { LandPreflightResult, LandResult } from "./land-contracts.ts"
import type {
  TaskDeletionState,
  TaskProgress,
  TaskQuotaResumeState,
  TaskScheduledStart,
  TaskWorkerReport,
} from "./task-state-contracts.ts"

export * from "../automations/automation-contracts.ts"

export type {
  AttentionInboxItem,
  AttentionInboxState,
  EngineActivityDetail,
  EngineActivityKind,
  TaskActivityState,
  TurnInterruption,
} from "./attention-contracts.ts"
export {
  ATTENTION_INBOX_STATES,
  CONTINUE_NOTE,
  attentionInboxItemKey,
  isAttentionInboxState,
  isRoutineInboxState,
  itemTab,
} from "./attention-contracts.ts"

export type {
  Delivery,
  DeliveryMissingCause,
  DeliveryOutcome,
  DeliveryReport,
  DeliverySource,
  DeliveryStatus,
} from "./delivery-contracts.ts"
export {
  DELIVERY_OUTCOMES,
  DELIVERY_STALL_MS,
  DELIVERY_SUMMARY_MAX_CHARS,
  MAX_DELIVERIES_PER_TASK,
  RECENT_DELIVERIES_DEFAULT_LIMIT,
  deliveryFooter,
} from "./delivery-contracts.ts"
export type { RunnabilityVerdict, SkipReason, SkipVerdict } from "./runnability-contracts.ts"
export { SHOULD_RUN_SKIP_EXIT_CODE, SKIP_REASONS } from "./runnability-contracts.ts"
export type {
  Gate,
  GateAnswer,
  GateAnswerSurface,
  GateInboxDetail,
  GateOption,
  GateStatus,
  GatesPayload,
} from "./gate-contracts.ts"
export { GATE_REVIEW_MAX } from "./gate-contracts.ts"
export type {
  LandPreflightResult,
  LandRepoPreflight,
  LandRepoResult,
  LandRepoStatus,
  LandResult,
  SyncRepoResult,
  SyncReposResult,
} from "./land-contracts.ts"

export type VendorId = string
export type TaskStatus = "backlog" | "in_progress" | "in_review" | "done" | "canceled" | "error"

export interface EngineQuotaWindow {
  readonly kind: string
  readonly label: string
  readonly percent: number
  readonly resetsAt: number | null
}

export type EngineQuotaSource = "direct" | "profile" | "magpie"

export interface EngineQuotaAccount {
  readonly id: string
  readonly label: string
  readonly source: EngineQuotaSource
  readonly also?: readonly EngineQuotaSource[]
  readonly plan?: string
  readonly active?: boolean
  readonly stale?: boolean
  readonly error?: string
  readonly unread?: boolean
  readonly windows: readonly EngineQuotaWindow[]
  readonly capturedAt: number
}

export interface EngineQuotaUsage {
  readonly windows: readonly EngineQuotaWindow[]
  readonly capturedAt: number
  readonly accounts?: readonly EngineQuotaAccount[]
  readonly via?: "magpie"
}

export interface EngineQuotaOverlay {
  readonly accounts: readonly EngineQuotaAccount[]
  readonly routed: boolean
}

export interface TaskPRStatus {
  readonly provider: "github" | "gitlab" | "bitbucket" | "unknown"
  readonly lifecycle: "creating" | "open" | "ready_to_merge" | "merged" | "closed" | "unknown"
  readonly checkState: "none" | "pending" | "passing" | "failing" | "unknown"
  readonly number?: number
  readonly url?: string
  readonly title?: string
  readonly additions?: number
  readonly deletions?: number
  readonly baseRef?: string
  readonly reviewDecision?: string
  readonly mergeable?: string
  readonly mergeState?: string
  readonly headSha?: string
  readonly lastCheckedAt?: string
  readonly lastError?: string
}

export interface TaskExtraRepo {
  readonly name: string
  readonly repo: string
  readonly branch: string
  readonly worktreePath: string
  readonly baseRef?: string
  readonly prStatus?: TaskPRStatus
}

export interface TaskDispatcherGroup {
  readonly id: string
  readonly seq: number
  readonly botId: string
  readonly thread?: string
}

export interface TaskDispatcher {
  readonly taskId: string
  readonly tabId: string
  readonly group?: TaskDispatcherGroup
}

export interface ReparentResult {
  readonly parentTaskId: string | null
  readonly dispatcher: TaskDispatcher | null
  readonly moved: readonly string[]
}

export interface TaskPtyAlias {
  readonly taskId: string
  readonly tabId: string
}

export interface TaskLinkedWorkItem {
  readonly provider: "github"
  readonly type: "issue" | "pr"
  readonly number: number
  readonly title: string
  readonly url: string
}

export interface TaskSessionPr {
  readonly url: string
  readonly addedAt: string
  readonly status?: TaskPRStatus
}

export interface DaemonTask {
  readonly id: string
  readonly title: string
  readonly repo: string
  readonly branch: string
  readonly worktreePath: string
  readonly kind?: "task" | "dir"
  readonly noProject?: boolean
  readonly connector?: string
  readonly routine?: TaskRoutineLink
  readonly status: TaskStatus
  readonly pinned?: boolean
  readonly kept?: boolean
  readonly notes?: string
  readonly todos?: readonly TaskTodo[]
  readonly archived?: boolean
  readonly vendor?: VendorId
  readonly command?: string
  readonly observedLanguage?: ObservedLanguage
  readonly prStatus?: TaskPRStatus
  readonly modelEffort?: string
  readonly model?: string
  readonly profile?: string
  readonly groupId?: string
  readonly groupTitle?: string
  readonly deletion?: TaskDeletionState
  readonly quotaResume?: TaskQuotaResumeState
  readonly scheduledStart?: TaskScheduledStart
  readonly autoFixCi?: AutoFixState
  readonly linkedWorkItem?: TaskLinkedWorkItem
  readonly dispatcher?: TaskDispatcher
  readonly parentTaskId?: string
  readonly sharesWorkspaceOf?: string
  readonly cwdSubpath?: string
  readonly ptyAlias?: TaskPtyAlias
  readonly requireReport?: boolean
  readonly worktreeOnly?: boolean
  readonly worktreeRemoved?: boolean
  readonly engineTitle?: string
  readonly prompt?: string
  readonly baseRef?: string
  readonly worktreeName?: string
  readonly gitRepo?: string
  readonly extraRepos?: readonly TaskExtraRepo[]
  readonly workspace?: TaskWorkspace
  readonly report?: TaskWorkerReport
  readonly progress?: TaskProgress
  readonly sessionPrs?: readonly TaskSessionPr[]
  readonly createdAt: string
  readonly updatedAt: string
}

export interface AdoptableWorktree {
  readonly path: string
  readonly branch: string
  readonly head: string
  readonly dirty: boolean | null
  readonly roveManaged: boolean
  readonly lastActivityMs: number
}

export interface DaemonOrchestrator extends CheckpointOrchestrator {
  activeTaskSignal?(): (() => string | null) | undefined
  subscribeTasks(listener: (tasks: readonly DaemonTask[]) => void): () => void
  listTasks(): DaemonTask[]
  getTask(id: string): DaemonTask | undefined
  createTask(input: {
    id?: string
    repo: string
    title?: string
    branch?: string
    baseRef?: string
    worktreeName?: string
    vendor?: VendorId
    command?: string
    modelEffort?: string
    model?: string
    profile?: string
    groupId?: string
    dispatcher?: TaskDispatcher
    routine?: TaskRoutineLink
    extraRepos?: readonly { readonly repo: string; readonly baseRef?: string }[]
    forkFrom?: string
    forkAt?: number
    parentTaskId?: string
    workspace?: TaskWorkspace
  }): Promise<DaemonTask>
  ensureProject(repo: string): Promise<string>
  settleProjectRows(hasTabs: (taskId: string) => boolean): Promise<void>
  openDirectoryTask(input: {
    id?: string
    dir: string
    vendor?: VendorId
    noProject?: boolean
    ownFolder?: boolean
    title?: string
    model?: string
    modelEffort?: string
    profile?: string
    routine?: TaskRoutineLink
    parentTaskId?: string
    dispatcher?: TaskDispatcher
  }): Promise<DaemonTask>
  moveTaskToProject(id: string, repo: string | null): Promise<{ repo: string | null; moved: readonly string[] }>
  ensureWorktree(id: string, opts?: { onProgress?: (percent: number) => void }): Promise<string>
  forgetProject(repo: string): Promise<void>
  setTitle(id: string, title: string, opts?: { fromEngine?: boolean }): Promise<void>
  setBranch(id: string, branch: string, onPhase?: (name: string) => void): Promise<void>
  observeLanguage(id: string, text: string): Promise<void>
  setVendor(id: string, vendor: VendorId, effort?: string, model?: string): Promise<void>
  setCommand(id: string, command: string, vendor?: VendorId): Promise<void>
  setPinned(id: string, pinned?: boolean): Promise<void>
  setKept(id: string, kept: boolean): Promise<void>
  setGroup(id: string, group: { id: string; title: string } | null): Promise<void>
  setConnector(id: string, connector: string | null): Promise<void>
  updateNotes(
    id: string,
    edit: { notes?: string; ops?: readonly TodoOp[] },
  ): Promise<{ notes?: string; todos: readonly TaskTodo[] }>
  setParent(id: string, parentId: string | null, replyTab?: string): Promise<ReparentResult>
  setArchived(id: string, archived: boolean): Promise<void>
  promoteChildren(id: string): Promise<void>
  adoptChildren(id: string, childIds: readonly string[]): Promise<void>
  setRequireReport(id: string, required: boolean): Promise<void>
  setWorktreeOnly(id: string, on: boolean): Promise<void>
  moveTask(id: string, delta: -1 | 1): Promise<void>
  moveTaskToTop(id: string): Promise<void>
  moveProject(repo: string, target: string, side: "before" | "after"): Promise<void>
  setStatus(id: string, status: TaskStatus): Promise<void>
  setWorkerReport(id: string, report: Omit<TaskWorkerReport, "at">): Promise<void>
  setProgress(id: string, note: string | null): Promise<void>
  setPRStatus(id: string, status: TaskPRStatus | null, repoName?: string): Promise<void>
  addSessionPr(id: string, url: string): Promise<void>
  setSessionPrStatus(id: string, url: string, status: TaskPRStatus): Promise<void>
  setLinkedWorkItem(id: string, item: TaskLinkedWorkItem | null): Promise<void>
  setQuotaResume(id: string, state: TaskQuotaResumeState | null): Promise<void>
  setScheduledStart(id: string, state: TaskScheduledStart | null): Promise<void>
  setAutoFixCi(id: string, state: AutoFixState | null): Promise<void>
  setPrompt(id: string, prompt: string): Promise<void>
  deleteTask(id: string, options?: TaskDeleteOptions): Promise<void>
  prepareTaskDeletion(
    id: string,
    options?: TaskDeleteOptions,
    tell?: (left: CheckpointsLeft) => void,
    onLost?: (taskId: string, lost: LostWork, worktreePath: string) => void,
  ): Promise<boolean>
  spawnChildTask(input: SpawnChildInput): Promise<SpawnChildResult>
  createMigratedChild(input: MigratedChildInput): Promise<DaemonTask>
  setPtyAlias(id: string, alias: TaskPtyAlias | null): Promise<void>
  beginTaskDeletion(id: string): Promise<boolean>
  finishTaskDeletion(id: string): Promise<void>
  landPreflight(id: string, repo?: string): Promise<LandPreflightResult>
  landTask(
    id: string,
    options?: {
      strategy?: "merge" | "squash"
      deleteBranch?: boolean
      removeWorktree?: boolean
      callerCwd?: string
      repo?: string
    },
  ): Promise<LandResult>
  setActiveTask(id: string | null): Promise<void>
  clearWorktreePath(id: string): Promise<void>
  discoverAdoptableWorktrees(repo: string): Promise<readonly AdoptableWorktree[]>
  adoptWorktree(input: {
    repo: string
    worktreePath: string
    branch?: string
    vendor?: VendorId
    title?: string
    ifExists: "return" | "error"
  }): Promise<DaemonTask>
}

export interface AgentTurn {
  readonly id: string
  readonly sessionId: string
  readonly model?: string
  readonly startedAt: number
  readonly endedAt: number
  readonly usage?: {
    readonly input_tokens?: number
    readonly output_tokens?: number
    readonly cache_read_input_tokens?: number
    readonly cache_creation_input_tokens?: number
    readonly cache_creation_1h_input_tokens?: number
  }
}

export interface AgentTurnRecord extends Omit<AgentTurn, "sessionId"> {
  readonly taskId: string
  readonly tabId?: string
  readonly vendor?: VendorId
  readonly sessionId?: string
  readonly repo?: string
}

export type TaskOutcomeResult = "merged" | "closed" | "abandoned"

export interface TaskOutcome {
  readonly taskId: string
  readonly title: string
  readonly repo: string
  readonly vendor: string | null
  readonly model: string | null
  readonly createdAt: string
  readonly endedAt: string
  readonly result: TaskOutcomeResult
  readonly pr: string | null
  readonly additions: number | null
  readonly deletions: number | null
  readonly tokens: {
    readonly input: number
    readonly cacheRead: number
    readonly cacheWrite: number
    readonly output: number
  }
  readonly usd: number | null
}

export interface UpdateInfo {
  readonly current: string
  readonly latest: string
  readonly hasUpdate: boolean
}

export type { EngineContextCost, EngineContextUsage } from "../activity/engine-context-usage.ts"

export interface WorktreeChanges {
  readonly added: number
  readonly deleted: number
  readonly behind?: number
  readonly ahead?: number
  readonly head?: string
}
