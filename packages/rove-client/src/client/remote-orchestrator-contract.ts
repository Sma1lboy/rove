import type { ReadableState } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import type { CommandTab, EngineTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import type { UpdateInfo } from "@sma1lboy/rove-core/version.ts"
import type { ChannelName, NoticeEventPayload, SubscribeRole } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type {
  CellPixelSize,
  TabClosePayload,
  TabOpenPayload,
  TabRenamePayload,
  UiPrefsPayload,
  UiPromptPayload,
} from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { RowStatusPayload } from "@sma1lboy/rove-daemon/daemon/stores/row-status-store.ts"
import type { TabsChangedPayload } from "@sma1lboy/rove-daemon/daemon/stores/tabs-store.ts"
import type { ModPaneView } from "@sma1lboy/rove-daemon/mods/mod-tree.ts"
import type {
  ActiveGate,
  AttentionInboxItem,
  ContextUsageMap,
  EngineLifecycleMap,
  EngineTabStateMap,
  RowTokenMap,
  TaskEngineState,
  TaskJobState,
  TranscriptActivityMap,
  UsageSnapshotMap,
  WorktreeChangesMap,
} from "./remote-orchestrator-payloads.ts"

export interface TabAddSignal {
  readonly taskId: string
  readonly tab: EngineTab | CommandTab
  readonly at: number
}

export type DaemonConnectionState = "online" | "disconnected"

export interface RemoteOrchestratorOptions {
  readonly expectForeignHome?: boolean
  readonly onPeerIdentity?: (peer: {
    hostname: string
    homeDir: string
    daemonPid: number
    roveVersion: string
  }) => void
  readonly ensureReachable?: () => Promise<unknown>
  readonly reconnectMaxDelayMs?: number
  readonly role?: SubscribeRole
  readonly channels?: readonly ChannelName[]
  readonly cellPixelSize?: CellPixelSize | null
  readonly graphicsOut?: (data: Buffer) => void
}

export type RawChannel = "state" | "machines" | "connectors" | "spaces"

export interface OrchestratorSignals {
  readonly writeGraphics: (data: Buffer) => void
  readonly tasksAcc: ReadableState<Task[]>
  readonly setTasks: (next: Task[]) => void
  readonly taskWire?: import("./remote-orchestrator-tasks.ts").TaskWire
  readonly setActiveTaskSig: (next: string | null) => void
  readonly setUpdateSig: (next: UpdateInfo | null) => void
  readonly setDaemonVersionSig: (next: string | null) => void
  readonly setDaemonRestartingSig: (next: boolean) => void
  readonly engineStateAcc: ReadableState<ReadonlyMap<string, TaskEngineState>>
  readonly setEngineStateSig: (next: ReadonlyMap<string, TaskEngineState>) => void
  readonly engineTabStateAcc: ReadableState<EngineTabStateMap>
  readonly setEngineTabStateSig: (next: EngineTabStateMap) => void
  readonly setAttentionInboxSig: (next: readonly AttentionInboxItem[]) => void
  readonly setGatesSig: (next: readonly ActiveGate[]) => void
  readonly taskJobsAcc: ReadableState<ReadonlyMap<string, TaskJobState>>
  readonly setTaskJobsSig: (next: ReadonlyMap<string, TaskJobState>) => void
  readonly rowTokensAcc: ReadableState<RowTokenMap>
  readonly modPanesAcc: ReadableState<readonly ModPaneView[]>
  readonly setModPanesSig: (next: readonly ModPaneView[]) => void
  readonly setRowTokensSig: (next: RowTokenMap) => void
  readonly worktreeChangesAcc: ReadableState<WorktreeChangesMap | null>
  readonly setWorktreeChangesSig: (next: WorktreeChangesMap | null) => void
  readonly usageSnapshotAcc: ReadableState<UsageSnapshotMap | null>
  readonly setUsageSnapshotSig: (next: UsageSnapshotMap | null) => void
  readonly contextUsageAcc: ReadableState<ContextUsageMap | null>
  readonly setContextUsageSig: (next: ContextUsageMap | null) => void
  readonly transcriptActivityAcc: ReadableState<TranscriptActivityMap | null>
  readonly setTranscriptActivitySig: (next: TranscriptActivityMap | null) => void
  readonly setNoticeSig: (next: NoticeEventPayload | null) => void
  readonly setTabOpenSig: (next: TabOpenPayload | null) => void
  readonly setTabCloseSig: (next: TabClosePayload | null) => void
  readonly setTabRenameSig: (next: TabRenamePayload | null) => void
  readonly setTabAddSig: (next: TabAddSignal | null) => void
  readonly emitTabsChanged: (event: TabsChangedPayload) => void
  readonly emitRowStatus: (payload: RowStatusPayload) => void
  readonly setUiPromptSig: (next: UiPromptPayload | null) => void
  readonly engineLifecycleAcc: ReadableState<EngineLifecycleMap>
  readonly setEngineLifecycleSig: (next: EngineLifecycleMap) => void
  readonly setUiPrefsSig: (next: UiPrefsPayload | null) => void
  readonly setRawSig: (name: RawChannel, payload: unknown) => void
  readonly setKeybindingsRevSig: (next: number | null) => void
  readonly setConnectionState: (next: DaemonConnectionState) => void
}

export const RECONNECT_LOG_ATTEMPT_CEILING = 100

export function shouldLogReconnectAttempt(attempt: number): boolean {
  if (attempt > RECONNECT_LOG_ATTEMPT_CEILING) return false
  return attempt === 1 || attempt % 10 === 0
}
