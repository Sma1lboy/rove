import { runsBot } from "../contracts/bot-rows.ts"
import { type AttentionInboxItem, type TaskActivityState, itemTab } from "../contracts/contracts.ts"
import type { SerializedTask } from "../contracts/protocol.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { aliasKey } from "../pty/pty-alias.ts"
import type { DaemonEventBus } from "../runtime/event-bus.ts"
import { isGroupTab } from "../tasks/group-tab.ts"
import {
  type RowStatus,
  type TabStatus,
  type TaskStatus,
  sameTaskStatus,
  tabStatus,
  taskStatus,
  withPaneAsk,
} from "../tasks/row-status.ts"
import type { RestoredSession } from "./attention-inbox.ts"
import { type Viewer, type ViewerInfo, parseViewerInfo } from "./viewers.ts"

export interface RowStatusPayload {
  readonly tasks: Readonly<Record<string, TaskStatus>>
  readonly rev: number
}

export interface StatusSession {
  readonly key: string
  readonly alive: boolean
  readonly restored?: boolean
  readonly evicted?: boolean
  readonly generation?: string
}

export interface RowStatusDeps {
  readonly bus: Pick<DaemonEventBus, "publish" | "onPublish" | "snapshot">
  readonly listSessions: () => Promise<readonly StatusSession[] | null>
  readonly readEpisode: (taskId: string, tabId: string | null, at: number) => Promise<unknown>
  readonly dropEpisode?: (taskId: string, tabId: string | null, at: number) => Promise<unknown>
  readonly anyGui: () => boolean
  readonly tabIdsOf?: (taskId: string) => readonly string[] | null
  readonly tablessOf?: (taskId: string) => { readonly state: TaskActivityState; readonly at: number } | undefined
  readonly onSessions?: (sessions: readonly StatusSession[]) => void
  readonly onRestored?: (sessions: readonly RestoredSession[]) => void
  readonly now?: () => number
}

export interface QueueStamps {
  stamps(): ReadonlyMap<string, string>
  onChange(listener: () => void): void
}

const POLL_ATTACHED_MS = 2_000
const POLL_IDLE_MS = 10_000
const PUBLISH_DEBOUNCE_MS = 40

const tabKey = (taskId: string, tabId: string) => `${taskId}::${tabId}`
function restoredOf(list: readonly StatusSession[]): RestoredSession[] {
  return list.flatMap((s) => {
    const match = /^(.+?)::(.+)$/.exec(s.key)
    return s.restored && !s.evicted && !s.alive && s.generation && match?.[1] && match[2]
      ? [{ taskId: match[1], tabId: match[2], generation: s.generation }]
      : []
  })
}

const episodeKey = (item: AttentionInboxItem) => tabKey(item.taskId ?? "", itemTab(item) ?? "")

function sameSessions(
  a: ReadonlyMap<string, { alive: boolean; restored: boolean }>,
  b: ReadonlyMap<string, { alive: boolean; restored: boolean }>,
): boolean {
  if (a.size !== b.size) return false
  for (const [key, av] of a) {
    const bv = b.get(key)
    if (!bv || av.alive !== bv.alive || av.restored !== bv.restored) return false
  }
  return true
}

function addTaskTabKey(tabsByTask: Map<string, Set<string>>, key: string): void {
  const sep = key.indexOf("::")
  if (sep <= 0) return
  const taskId = key.slice(0, sep)
  const restStart = sep + 2
  const nextSep = key.indexOf("::", restStart)
  const tabId = nextSep === -1 ? key.slice(restStart) : key.slice(restStart, nextSep)
  if (!tabId || isGroupTab(tabId)) return
  let set = tabsByTask.get(taskId)
  if (!set) {
    set = new Set()
    tabsByTask.set(taskId, set)
  }
  set.add(tabId)
}

export class RowStatusStore {
  private readonly tabActivity = new Map<string, { state: TaskActivityState; at: number }>()
  private inbox: readonly AttentionInboxItem[] = []
  private tasks: readonly SerializedTask[] = []
  private botTaskIds = new Set<string>()
  private readonly jobs = new Map<string, number>()
  private sessions = new Map<string, { alive: boolean; restored: boolean }>()
  private readonly viewing = new Map<
    string,
    { viewer: string; taskId: string; tabId: string | null; info: ViewerInfo }
  >()
  private readonly answered = new Map<string, number>()
  private readonly handled = new Map<string, number>()
  private readonly engines = new Map<string, string>()
  private status: Record<string, TaskStatus> = {}
  private rev = 0
  private publishTimer: ReturnType<typeof setTimeout> | null = null
  private pollTimer: ReturnType<typeof setTimeout> | null = null
  private readonly off: () => void
  private readonly now: () => number
  private closed = false
  private queue: QueueStamps | null = null

  constructor(private readonly deps: RowStatusDeps) {
    this.now = deps.now ?? Date.now
    for (const event of deps.bus.snapshot()) this.take(event.channel, event.payload)
    this.off = deps.bus.onPublish((event) => {
      if (this.take(event.channel, event.payload)) this.schedule()
    })
    this.schedule()
    void this.poll()
  }

  list(): RowStatusPayload {
    return { tasks: this.status, rev: this.rev }
  }

  setViewing(
    clientId: number,
    viewer: string,
    taskId: string | null,
    tabId: string | null,
    info: ViewerInfo = parseViewerInfo({}, viewer),
  ): void {
    const key = `${clientId}:${viewer}`
    if (taskId === null) this.viewing.delete(key)
    else this.viewing.set(key, { viewer: viewer || `tui-${clientId}`, taskId, tabId, info })
    this.readViewedEpisodes()
    this.schedule()
  }

  viewers(taskId?: string): Viewer[] {
    return [...this.viewing.values()]
      .filter((v) => taskId === undefined || v.taskId === taskId)
      .map((v) => ({ viewer: v.viewer, taskId: v.taskId, ...(v.tabId ? { tabId: v.tabId } : {}), ...v.info }))
  }

  dropClient(clientId: number): void {
    let changed = false
    for (const key of [...this.viewing.keys()]) {
      if (key.startsWith(`${clientId}:`)) changed = this.viewing.delete(key) || changed
    }
    if (changed) this.schedule()
  }

  setAnswered(taskId: string, tabId: string, at = this.now()): void {
    const key = tabKey(taskId, tabId)
    this.answered.set(key, Math.max(at, this.answered.get(key) ?? 0))
    this.schedule()
  }

  followQueue(queue: QueueStamps): void {
    this.queue = queue
    queue.onChange(() => this.schedule())
    this.schedule()
  }

  setEngine(taskId: string, tabId: string, vendor: string | null): void {
    const key = tabKey(taskId, tabId)
    if ((this.engines.get(key) ?? null) === vendor) return
    if (vendor === null) this.engines.delete(key)
    else this.engines.set(key, vendor)
    this.schedule()
  }

  answeredAt(taskId: string, tabId: string): number | undefined {
    return this.answered.get(tabKey(taskId, tabId))
  }

  private handledAt(key: string): number | undefined {
    const at = Math.max(this.answered.get(key) ?? -1, this.handled.get(key) ?? -1)
    return at < 0 ? undefined : at
  }

  close(): void {
    this.closed = true
    this.off()
    if (this.publishTimer) clearTimeout(this.publishTimer)
    if (this.pollTimer) clearTimeout(this.pollTimer)
  }

  private take(channel: string, payload: unknown): boolean {
    if (channel === "engine-state") {
      const p = payload as { taskId?: string; tabId?: string; state?: TaskActivityState; at?: number }
      if (typeof p.taskId !== "string" || typeof p.state !== "string") return false
      if (typeof p.tabId === "string" && p.tabId) {
        const at = typeof p.at === "number" ? p.at : this.now()
        this.tabActivity.set(tabKey(p.taskId, p.tabId), { state: p.state, at })
      }
      return true
    }
    if (channel === "attention.inbox") {
      const next = (payload as { items?: AttentionInboxItem[] }).items ?? []
      const kept = new Set(next.map(episodeKey))
      for (const key of this.inbox.map(episodeKey)) if (!kept.has(key)) this.handled.set(key, this.now())
      this.inbox = next
      this.readViewedEpisodes()
      return true
    }
    if (channel === "task.snapshot") {
      this.tasks = (payload as { tasks?: SerializedTask[] }).tasks ?? []
      const bots = new Set<string>()
      for (const task of this.tasks) {
        if (runsBot(task.connector)) bots.add(task.id)
      }
      this.botTaskIds = bots
      this.readViewedEpisodes()
      return true
    }
    if (channel === "tabs.changed") return true
    if (channel === "task.jobs") {
      const p = payload as { taskId?: string; phase?: string }
      if (typeof p.taskId !== "string") return false
      if (p.phase === "running") this.jobs.set(p.taskId, this.now())
      else this.jobs.delete(p.taskId)
      return true
    }
    return false
  }

  private readViewedEpisodes(): void {
    for (const item of this.inbox) {
      if (item.detail?.gate || item.detail?.delivery || item.detail?.routine) continue
      if (item.taskId === null || !this.isViewed(item.taskId, item.tabId)) continue
      const reply = item.state === "turn_complete" && this.isBotChat(item.taskId)
      if (!reply && !item.unread) continue
      void ((reply && this.deps.dropEpisode) || this.deps.readEpisode)(item.taskId, itemTab(item), item.at).catch(
        (err) => logDaemonError("row-status-read", err),
      )
    }
  }

  private isBotChat(taskId: string): boolean {
    return this.botTaskIds.has(taskId)
  }

  private isViewed(taskId: string, tabId: string | null): boolean {
    for (const v of this.viewing.values()) {
      if (v.taskId === taskId && (tabId === null || v.tabId === tabId)) return true
    }
    return false
  }

  private async poll(): Promise<void> {
    if (this.closed) return
    try {
      const list = await this.deps.listSessions()
      if (list) {
        this.deps.onSessions?.(list)
        this.deps.onRestored?.(restoredOf(list))
        const next = new Map(list.map((s) => [s.key, { alive: s.alive, restored: s.restored === true }]))
        if (!sameSessions(this.sessions, next)) {
          this.sessions = next
          this.schedule()
        }
      }
    } catch (err) {
      logDaemonError("row-status-poll", err)
    }
    if (this.closed) return
    this.pollTimer = setTimeout(() => void this.poll(), this.deps.anyGui() ? POLL_ATTACHED_MS : POLL_IDLE_MS)
    this.pollTimer.unref?.()
  }

  private schedule(): void {
    if (this.publishTimer || this.closed) return
    this.publishTimer = setTimeout(() => {
      this.publishTimer = null
      this.recompute()
    }, PUBLISH_DEBOUNCE_MS)
    this.publishTimer.unref?.()
  }

  private paneAsks(): Map<string, { pane: string; at: number }> {
    const asks = new Map<string, { pane: string; at: number }>()
    for (const [key, { state, at }] of this.tabActivity) {
      const [taskId, tabId, pane] = key.split("::")
      if (!taskId || !tabId || !pane || state !== "permission_needed" || (this.handledAt(key) ?? -1) >= at) continue
      asks.set(tabKey(taskId, tabId), { pane, at })
    }
    return asks
  }

  private recompute(): void {
    const pending = new Map<string, { state: string; at: number }>()
    for (const item of this.inbox) {
      if (item.state === "turn_complete" && !item.unread) continue
      if (item.taskId !== null) pending.set(episodeKey(item), { state: item.state, at: item.at })
    }
    const tabsByTask = new Map<string, Set<string>>()
    for (const key of this.tabActivity.keys()) addTaskTabKey(tabsByTask, key)
    for (const key of this.sessions.keys()) addTaskTabKey(tabsByTask, key)
    for (const key of pending.keys()) addTaskTabKey(tabsByTask, key)

    const asks = this.paneAsks()
    const viewedTasks = new Set<string>()
    const viewedTabs = new Set<string>()
    for (const v of this.viewing.values()) {
      viewedTasks.add(v.taskId)
      if (v.tabId !== null) viewedTabs.add(tabKey(v.taskId, v.tabId))
    }

    const queued = this.queue?.stamps()
    if (queued) for (const key of queued.keys()) addTaskTabKey(tabsByTask, key)
    const now = this.now()
    const next: Record<string, TaskStatus> = {}
    for (const task of this.tasks) {
      const resumeAt = task.quotaResume?.resumeAt ? Date.parse(task.quotaResume.resumeAt) : Number.NaN
      const autoResumes = Number.isFinite(resumeAt) && resumeAt > now
      const alias = task.ptyAlias
      const tabIds = tabsByTask.get(task.id) ?? new Set<string>()
      const aliasSession = alias ? this.sessions.get(aliasKey(alias)) : undefined
      if (alias && aliasSession) tabIds.add(alias.tabId)
      const listed = this.deps.tabIdsOf?.(task.id)
      if (listed && tabIds.size > 0) {
        if (listed.length > 4) {
          const allowed = new Set(listed)
          for (const tabId of [...tabIds]) if (!allowed.has(tabId)) tabIds.delete(tabId)
        } else {
          for (const tabId of [...tabIds]) if (!listed.includes(tabId)) tabIds.delete(tabId)
        }
      }
      const tabs: Record<string, TabStatus> = {}
      for (const tabId of tabIds) {
        const key = tabKey(task.id, tabId)
        const activity = this.tabActivity.get(key)
        const session = this.sessions.get(key) ?? (alias?.tabId === tabId ? aliasSession : undefined)
        const own = tabStatus({
          ...(activity ? { activity } : {}),
          ...(pending.has(key) ? { pending: pending.get(key) } : {}),
          viewed: viewedTabs.has(key),
          handledAt: this.handledAt(key),
          ...(session ? { session } : {}),
          ...(this.engines.has(key) ? { engine: this.engines.get(key) } : {}),
          ...(autoResumes ? { autoResumes: true } : {}),
        })
        const ask = asks.get(key)
        const status = ask ? withPaneAsk(own, ask) : own
        tabs[tabId] = queued ? { ...status, queue: queued.get(key) ?? "" } : status
      }
      const tablessActivity = this.deps.tablessOf?.(task.id)
      const tablessPending = pending.get(`${task.id}::`)
      const tabless: RowStatus | undefined =
        tablessPending && !viewedTasks.has(task.id) && tablessPending.state === "turn_complete"
          ? { kind: "unseen", since: tablessPending.at }
          : tablessActivity
            ? tabStatus({
                activity: tablessActivity,
                viewed: false,
                handledAt: this.handledAt(`${task.id}::`),
                ...(autoResumes ? { autoResumes: true } : {}),
              })
            : undefined
      const deletion = task.deletion
      const job = this.jobs.get(task.id)
      const status: TaskStatus = {
        task: taskStatus(tabs, {
          ...(tabless ? { tabless } : {}),
          ...(job !== undefined ? { job: { at: job } } : {}),
          ...(deletion
            ? { deletion: { failed: deletion.phase === "error", at: Date.parse(deletion.requestedAt) || 0 } }
            : {}),
        }),
        tabs,
      }
      next[task.id] = sameTaskStatus(this.status[task.id], status) ? (this.status[task.id] as TaskStatus) : status
    }
    const changed =
      Object.keys(next).length !== Object.keys(this.status).length ||
      Object.entries(next).some(([id, s]) => this.status[id] !== s)
    if (!changed) return
    this.status = next
    this.rev += 1
    this.deps.bus.publish("row.status", { tasks: this.status, rev: this.rev })
  }
}
