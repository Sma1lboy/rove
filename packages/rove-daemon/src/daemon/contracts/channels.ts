import { DAEMON_CHANNELS, type ModPaneView, type SpaceChannels } from "@sma1lboy/rove-mod-sdk/contract"
import type { FarArchives } from "./archive-contracts.ts"
import type {
  EngineEventPayload,
  EngineLifecyclePayload,
  GraphicsWritePayload,
  NoticeEventPayload,
  PanelShowPayload,
  SessionDeliverPayload,
  TabAddPayload,
  TabClosePayload,
  TabOpenPayload,
  TabRenamePayload,
  UiPromptPayload,
} from "./channels-events.ts"
import type { ConnectorHealthMap } from "./connector-health.ts"
import type {
  AttentionInboxItem,
  EngineActivityDetail,
  EngineContextUsage,
  EngineQuotaUsage,
  GatesPayload,
  TaskActivityState,
  UpdateInfo,
} from "./contracts.ts"
export type {
  CellPixelSize,
  EngineEventPayload,
  EngineLifecyclePayload,
  GraphicsWritePayload,
  NoticeEventPayload,
  PanelShowPayload,
  PaneClosePayload,
  SessionDeliverPayload,
  TabAddPayload,
  TabClosePayload,
  TabOpenPayload,
  TabRenamePayload,
  TerminalTabClosePayload,
  UiPromptPayload,
} from "./channels-events.ts"
import type { SharedStatePayload } from "../runtime/state-watcher.ts"
import type { DispatchSnapshot } from "../stores/dispatch-ledger.ts"
import type { RepoIssues } from "../stores/issues-store.ts"
import type { RowStatusPayload } from "../stores/row-status-store.ts"
import type { TabsChangedPayload } from "../stores/tabs-store.ts"
import type { TaskStatus } from "../tasks/row-status.ts"
import type { RowTokenMap } from "../tasks/row-tokens.ts"
import type { SerializedTask } from "./protocol.ts"

export interface ChannelPayloads extends SpaceChannels {
  "task.snapshot": { tasks: SerializedTask[]; seq?: number }
  "issue.snapshot": RepoIssues
  "tabs.changed": TabsChangedPayload
  "row.status": RowStatusPayload
  "dispatch.snapshot": DispatchSnapshot
  "active-task": { taskId: string | null }
  update: { info: UpdateInfo | null }
  "engine-state": {
    taskId: string
    tabId?: string
    state: TaskActivityState
    detail?: EngineActivityDetail
    sessionId?: string
    transcriptPath?: string
    at: number
  }
  "attention.inbox": { items: AttentionInboxItem[] }
  gates: GatesPayload
  participants: { at: number }
  "ui-prefs": {
    theme: string | null
    themeLight?: string | null
    themeDark?: string | null
    themeMode?: string | null
    transparentBackground: boolean
    focusAccent: string | null
    locale: string
    sortMode: "default" | "recent" | "attention" | "name"
    keysCollapsed: boolean
    projectFilter: string | null
  }
  keybindings: { rev: number }
  state: SharedStatePayload
  machines: MachinesPayload
  connectors: { health: ConnectorHealthMap }
  "task.tokens": { tokens: RowTokenMap }
  "task.jobs": {
    taskId: string
    kind: "ensureWorktree"
    phase: "running" | "done" | "error"
    progress?: number
    error?: string
  }
  "worktree.changes": {
    changes: Record<string, { added: number; deleted: number }>
    unreadable?: string[]
    noRepo?: string[]
  }
  "transcript.activity": {
    activity: Record<string, { mtimeMs: number; completionId: string | null; completionAt: number }>
  }
  "session.deliver": SessionDeliverPayload
  "tab.open": TabOpenPayload
  "tab.close": TabClosePayload
  "tab.rename": TabRenamePayload
  "tab.add": TabAddPayload
  "engine.lifecycle": EngineLifecyclePayload
  "engine.event": EngineEventPayload
  "notice.event": NoticeEventPayload
  "panel.show": PanelShowPayload
  "usage.snapshot": {
    usage: Record<string, EngineQuotaUsage>
  }
  "usage.context": {
    context: Record<string, EngineContextUsage>
  }
  "ui.prompt": UiPromptPayload
  "graphics.write": GraphicsWritePayload
  "mod.ui": { panes: readonly ModPaneView[] }
}

export interface MachineStatusWire {
  readonly alias: string
  readonly hostLabel: string
  readonly hostname?: string
  readonly state: "connecting" | "online" | "offline" | "unsupported" | "mismatch"
  readonly version?: string
  readonly duplicateOf?: string
  readonly error?: string
}

export interface MachineAsks {
  readonly attention: readonly AttentionInboxItem[]
  readonly gates: readonly unknown[]
}

export interface MachinesPayload {
  readonly machines: readonly MachineStatusWire[]
  readonly tasks: readonly SerializedTask[]
  readonly archives?: FarArchives
  readonly live: {
    readonly activity: Readonly<Record<string, unknown>>
    readonly changes: Readonly<Record<string, unknown>>
    readonly tokens: Readonly<Record<string, unknown>>
    readonly tabs?: Readonly<Record<string, number>>
    readonly status?: Readonly<Record<string, TaskStatus>>
    readonly asks?: Readonly<Record<string, MachineAsks>>
  }
}

export type UiPrefsPayload = ChannelPayloads["ui-prefs"]

export type WorktreeChangesPayload = ChannelPayloads["worktree.changes"]

export type TranscriptActivityPayload = ChannelPayloads["transcript.activity"]

export type ChannelName = keyof ChannelPayloads

export const CHANNEL_NAMES: readonly ChannelName[] = DAEMON_CHANNELS

type _everyChannelListed = [ChannelName] extends [(typeof DAEMON_CHANNELS)[number]] ? true : never
const _everyChannelListed: _everyChannelListed = true
void _everyChannelListed

const CHANNEL_NAME_SET: ReadonlySet<string> = new Set<string>(CHANNEL_NAMES)

export function isChannelName(value: unknown): value is ChannelName {
  return typeof value === "string" && CHANNEL_NAME_SET.has(value)
}

const isSpaceChannel = (name: string): boolean => name === "spaces" || name.startsWith("space.")

export function hears(
  client: { readonly channels: ReadonlySet<ChannelName> | null; readonly far?: boolean },
  channel: ChannelName,
): boolean {
  return !(client.far && isSpaceChannel(channel)) && (!client.channels || client.channels.has(channel))
}

export function normalizeChannelFilter(value: unknown): ReadonlySet<ChannelName> | null {
  if (!Array.isArray(value)) return null
  const set = new Set<ChannelName>()
  for (const name of value) if (isChannelName(name)) set.add(name)
  return set.size > 0 ? set : null
}
