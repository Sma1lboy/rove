import type { EngineActivityDetail, TaskActivityState } from "@sma1lboy/rove-core/engine/hook-events.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import type {
  ChannelPayloads,
  EngineQuotaAccount,
  EngineQuotaUsage,
  EngineQuotaWindow,
  SerializedTask,
  UiPrefsPayload,
} from "@sma1lboy/rove-daemon/daemon/protocol"

export interface TaskEngineState {
  readonly state: TaskActivityState
  readonly detail?: EngineActivityDetail
  readonly sessionId?: string
  readonly transcriptPath?: string
  readonly tabId?: string
  readonly at: number
}

export type EngineTabStateMap = ReadonlyMap<string, ReadonlyMap<string, TaskEngineState>>

export type AttentionInboxItem = ChannelPayloads["attention.inbox"]["items"][number]

export type ActiveGate = ChannelPayloads["gates"]["gates"][number]

export {
  type WorktreeChangesMap,
  parseWorktreeChangesPayload,
  sameWorktreeChangesMap,
} from "./remote-orchestrator-worktree-changes.ts"
export {
  type RowToken,
  type RowTokenMap,
  liveRowTokens,
  parseRowTokensPayload,
  sameRowTokenMap,
} from "./remote-orchestrator-row-tokens.ts"

export interface TaskJobState {
  readonly kind: "ensureWorktree"
  readonly progress?: number
}

export function describePayload(value: unknown): string {
  if (value === undefined) return "undefined"
  if (value === null) return "null"
  const type = Array.isArray(value) ? "array" : typeof value
  let text: string
  try {
    text = typeof value === "string" ? value : JSON.stringify(value)
  } catch {
    text = String(value)
  }
  if (text.length > 120) text = `${text.slice(0, 120)}…`
  return `${type}:${text}`
}

export function decodeUiPrefsPayload(payload: unknown): UiPrefsPayload | null {
  const p = payload as Partial<UiPrefsPayload> | undefined
  if (!p || typeof p !== "object" || !("theme" in p)) return null
  if (p.theme !== null && typeof p.theme !== "string") return null
  return {
    theme: typeof p.theme === "string" && p.theme.length > 0 ? p.theme : null,
    themeLight: typeof p.themeLight === "string" && p.themeLight.length > 0 ? p.themeLight : null,
    themeDark: typeof p.themeDark === "string" && p.themeDark.length > 0 ? p.themeDark : null,
    ...("themeMode" in p ? { themeMode: typeof p.themeMode === "string" ? p.themeMode : null } : {}),
    transparentBackground: p.transparentBackground !== false,
    focusAccent: typeof p.focusAccent === "string" ? p.focusAccent : null,
    locale: typeof p.locale === "string" ? p.locale : "",
    sortMode: p.sortMode === "recent" || p.sortMode === "attention" || p.sortMode === "name" ? p.sortMode : "default",
    keysCollapsed: p.keysCollapsed === true,
    projectFilter: typeof p.projectFilter === "string" && p.projectFilter.length > 0 ? p.projectFilter : null,
  }
}

export type UsageSnapshotMap = ReadonlyMap<string, EngineQuotaUsage>

export interface ContextUsage {
  readonly contextTokens: number
  readonly contextWindowTokens?: number
  readonly approximate?: boolean
  readonly inputTokens?: number
  readonly outputTokens?: number
  readonly cacheReadTokens?: number
  readonly cacheCreationTokens?: number
  readonly parts?: readonly ContextUsagePart[]
}
type ContextUsageItem = { readonly name: string; readonly tokens: number }
type ContextUsagePart = {
  readonly key: string
  readonly tokens: number
  readonly label?: string
  readonly items?: readonly ContextUsageItem[]
  readonly itemCount?: number
  readonly deferred?: true
}
function contextPart(p: Record<string, unknown>): ContextUsagePart {
  const items = Array.isArray(p.items)
    ? p.items.filter((i): i is ContextUsageItem => typeof i?.name === "string" && typeof i?.tokens === "number")
    : []
  return {
    key: p.key as string,
    tokens: p.tokens as number,
    ...(typeof p.label === "string" ? { label: p.label } : {}),
    ...(items.length > 0 ? { items: items.map(({ name, tokens }) => ({ name, tokens })) } : {}),
    ...(typeof p.itemCount === "number" ? { itemCount: p.itemCount } : {}),
    ...(p.deferred === true ? { deferred: true as const } : {}),
  }
}
export type ContextUsageMap = ReadonlyMap<string, ContextUsage>

const TOKEN_TOTAL_FIELDS = ["inputTokens", "outputTokens", "cacheReadTokens", "cacheCreationTokens"] as const

export function parseContextUsagePayload(payload: unknown): Map<string, ContextUsage> | null {
  const context = (payload as { context?: unknown } | undefined)?.context
  if (!context || typeof context !== "object" || Array.isArray(context)) return null
  const map = new Map<string, ContextUsage>()
  for (const [key, value] of Object.entries(context as Record<string, unknown>)) {
    const v = value as Record<string, unknown> | undefined
    if (typeof v?.contextTokens !== "number") return null
    if (v.contextWindowTokens !== undefined && typeof v.contextWindowTokens !== "number") return null
    const parts = v.parts
    if (
      parts !== undefined &&
      (!Array.isArray(parts) || !parts.every((p) => typeof p?.key === "string" && typeof p?.tokens === "number"))
    )
      return null
    const totals: Record<string, number> = {}
    for (const field of TOKEN_TOTAL_FIELDS) {
      const raw = v[field]
      if (raw === undefined) continue
      if (typeof raw !== "number") return null
      totals[field] = raw
    }
    map.set(key, {
      contextTokens: v.contextTokens,
      ...(typeof v.contextWindowTokens === "number" ? { contextWindowTokens: v.contextWindowTokens } : {}),
      ...(v.approximate === true ? { approximate: true } : {}),
      ...totals,
      ...(Array.isArray(parts) ? { parts: parts.map(contextPart) } : {}),
    })
  }
  return map
}

export function sameContextUsageMap(a: ContextUsageMap, b: ContextUsageMap): boolean {
  if (a.size !== b.size) return false
  for (const [key, value] of a) {
    const other = b.get(key)
    if (
      !other ||
      other.contextTokens !== value.contextTokens ||
      other.contextWindowTokens !== value.contextWindowTokens ||
      other.approximate !== value.approximate ||
      TOKEN_TOTAL_FIELDS.some((field) => other[field] !== value[field]) ||
      JSON.stringify(other.parts) !== JSON.stringify(value.parts)
    )
      return false
  }
  return true
}

export type EngineLifecycleState = { readonly subagents: number }
export type EngineLifecycleMap = ReadonlyMap<string, EngineLifecycleState>

export interface RecentTaskEvent {
  readonly kind: string
  readonly tabId?: string
  readonly vendor?: string
  readonly detail?: Record<string, unknown>
  readonly at: number
}

function parseQuotaWindows(raw: unknown): EngineQuotaWindow[] | null {
  if (!Array.isArray(raw)) return null
  const windows: EngineQuotaWindow[] = []
  for (const item of raw) {
    const w = item as { kind?: unknown; label?: unknown; percent?: unknown; resetsAt?: unknown } | undefined
    if (typeof w?.kind !== "string" || typeof w.label !== "string" || typeof w.percent !== "number") return null
    if (w.resetsAt !== null && typeof w.resetsAt !== "number") return null
    windows.push({ kind: w.kind, label: w.label, percent: w.percent, resetsAt: w.resetsAt })
  }
  return windows
}

const QUOTA_SOURCES = ["direct", "profile", "magpie"] as const

function parseQuotaAccounts(raw: unknown): EngineQuotaAccount[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    const a = item as Partial<Record<keyof EngineQuotaAccount, unknown>> | undefined
    const windows = parseQuotaWindows(a?.windows)
    const source = QUOTA_SOURCES.find((s) => s === a?.source)
    if (!windows || !source || typeof a?.id !== "string" || typeof a.label !== "string") return []
    const also = Array.isArray(a.also)
      ? [
          ...new Set(
            a.also.flatMap((item) => {
              const found = QUOTA_SOURCES.find((s) => s === item)
              return found && found !== source ? [found] : []
            }),
          ),
        ]
      : []
    return {
      id: a.id,
      label: a.label,
      source,
      ...(also.length > 0 ? { also } : {}),
      ...(typeof a.plan === "string" ? { plan: a.plan } : {}),
      ...(a.active === true ? { active: true } : {}),
      ...(a.stale === true ? { stale: true } : {}),
      ...(typeof a.error === "string" ? { error: a.error } : {}),
      windows,
      capturedAt: typeof a.capturedAt === "number" ? a.capturedAt : 0,
    }
  })
}

export function parseUsageSnapshotPayload(payload: unknown): Map<string, EngineQuotaUsage> | null {
  const usage = (payload as { usage?: unknown } | undefined)?.usage
  if (!usage || typeof usage !== "object" || Array.isArray(usage)) return null
  const map = new Map<string, EngineQuotaUsage>()
  for (const [vendor, value] of Object.entries(usage as Record<string, unknown>)) {
    const snapshot = value as { windows?: unknown; capturedAt?: unknown; accounts?: unknown; via?: unknown } | undefined
    const windows = parseQuotaWindows(snapshot?.windows)
    if (typeof snapshot?.capturedAt !== "number" || !windows) return null
    const accounts = parseQuotaAccounts(snapshot.accounts)
    map.set(vendor, {
      windows,
      capturedAt: snapshot.capturedAt,
      ...(accounts.length > 0 ? { accounts } : {}),
      ...(snapshot.via === "magpie" ? { via: "magpie" as const } : {}),
    })
  }
  return map
}

export function sameUsageSnapshotMap(a: UsageSnapshotMap, b: UsageSnapshotMap): boolean {
  if (a.size !== b.size) return false
  for (const [vendor, usage] of a) {
    const other = b.get(vendor)
    if (!other || JSON.stringify(other) !== JSON.stringify(usage)) return false
  }
  return true
}

export interface TranscriptActivity {
  readonly mtimeMs: number
  readonly completionId: string | null
  readonly completionAt: number
}

export type TranscriptActivityMap = ReadonlyMap<string, TranscriptActivity>

export function parseTranscriptActivityPayload(payload: unknown): Map<string, TranscriptActivity> | null {
  const activity = (payload as { activity?: unknown } | undefined)?.activity
  if (!activity || typeof activity !== "object" || Array.isArray(activity)) return null
  const map = new Map<string, TranscriptActivity>()
  for (const [path, value] of Object.entries(activity as Record<string, unknown>)) {
    const v = value as { mtimeMs?: unknown; completionId?: unknown; completionAt?: unknown } | undefined
    if (typeof v?.mtimeMs !== "number" || typeof v.completionAt !== "number") return null
    if (v.completionId !== null && typeof v.completionId !== "string") return null
    map.set(path, { mtimeMs: v.mtimeMs, completionId: v.completionId, completionAt: v.completionAt })
  }
  return map
}

export function sameTranscriptActivityMap(a: TranscriptActivityMap, b: TranscriptActivityMap): boolean {
  if (a.size !== b.size) return false
  for (const [path, v] of a) {
    const other = b.get(path)
    if (
      !other ||
      other.mtimeMs !== v.mtimeMs ||
      other.completionId !== v.completionId ||
      other.completionAt !== v.completionAt
    )
      return false
  }
  return true
}

export {
  type DaemonConnectionState,
  type OrchestratorSignals,
  type RemoteOrchestratorOptions,
  type TabAddSignal,
  RECONNECT_LOG_ATTEMPT_CEILING,
  shouldLogReconnectAttempt,
} from "./remote-orchestrator-contract.ts"

export function deserializeTask(s: SerializedTask): Task {
  return {
    id: toTaskId(s.id),
    title: s.title,
    repo: s.repo,
    branch: s.branch,
    worktreePath: s.worktreePath,
    kind: (s.kind as string) === "main" ? "dir" : s.kind,
    ...(s.noProject || (s as { scratch?: boolean }).scratch ? { noProject: true } : {}),
    ...(s.connector ? { connector: s.connector } : {}),
    ...(s.routine ? { routine: s.routine } : {}),
    status: s.status,
    pinned: s.pinned,
    ...(s.kept ? { kept: true } : {}),
    ...(s.notes ? { notes: s.notes } : {}),
    ...(s.todos ? { todos: s.todos } : {}),
    ...(s.archived ? { archived: true } : {}),
    vendor: s.vendor,
    command: s.command,
    prStatus: s.prStatus,
    modelEffort: s.modelEffort,
    model: s.model,
    tier: s.tier,
    ...(s.profile ? { profile: s.profile } : {}),
    groupId: s.groupId,
    groupTitle: s.groupTitle,
    observedLanguage: s.observedLanguage,
    deletion: s.deletion,
    quotaResume: s.quotaResume,
    scheduledStart: s.scheduledStart,
    ...(s.autoFixCi ? { autoFixCi: s.autoFixCi } : {}),
    linkedWorkItem: s.linkedWorkItem,
    dispatcher: s.dispatcher,
    ...(s.parentTaskId ? { parentTaskId: toTaskId(s.parentTaskId) } : {}),
    ...(s.sharesWorkspaceOf ? { sharesWorkspaceOf: toTaskId(s.sharesWorkspaceOf) } : {}),
    ...(s.cwdSubpath ? { cwdSubpath: s.cwdSubpath } : {}),
    ...(s.ptyAlias ? { ptyAlias: s.ptyAlias } : {}),
    ...(s.extraRepos?.length ? { extraRepos: s.extraRepos } : {}),
    ...(s.workspace ? { workspace: s.workspace } : {}),
    ...(s.sessionPrs?.length ? { sessionPrs: s.sessionPrs } : {}),
    requireReport: s.requireReport,
    ...(s.worktreeOnly ? { worktreeOnly: true } : {}),
    prompt: s.prompt,
    baseRef: s.baseRef,
    worktreeName: s.worktreeName,
    ...(s.gitRepo ? { gitRepo: s.gitRepo } : {}),
    report: s.report,
    ...(s.progress ? { progress: s.progress } : {}),
    ...(s.repoId ? { repoId: s.repoId } : {}),
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  }
}
