import { groupTabSession } from "@sma1lboy/rove-core/bots/group-session.ts"
import { sessionProtocol } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { protocolEntry, supportsStructuredHistory } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { taskSessionId } from "@sma1lboy/rove-core/engine/history/task-transcript.ts"
import { isGroupTab } from "@sma1lboy/rove-core/engine/session/group-tab.ts"
import { readTabsSnapshot } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { leftSessions } from "@sma1lboy/rove-core/tabs/terminal-tab-shapes.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { startFileWatchTrigger } from "@sma1lboy/rove-daemon/daemon/automations/file-watch-trigger.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { canonicalEngineTab } from "@sma1lboy/rove-daemon/daemon/stores/engine-tabs.ts"
import { taskOrigin } from "../ops/args.ts"
import { readBridgeOutput } from "../ops/session/insight.ts"
import type { BridgeApi } from "../ops/types.ts"
import { BridgeError, type TranscriptUpdatePush } from "../transport/protocol.ts"

const DEFAULT_DEBOUNCE_MS = 60
const WATCH_DEBOUNCE_MS = 80
const PAGE_LIMIT = 50

interface TranscriptReadArgs {
  readonly taskId: string
  readonly tab?: string
  readonly cursor?: string
  readonly source?: "auto" | "history" | "terminal"
  readonly limit?: number
  readonly visitor?: boolean
}

interface TranscriptReadResult {
  readonly source?: "history" | "terminal"
  readonly history?: {
    readonly sessionId?: string
    readonly messages?: readonly unknown[]
    readonly firstIndex?: number
    readonly totalMessages?: number
  }
  readonly terminal?: {
    readonly tail?: readonly string[]
  }
  readonly cursor?: string | null
  readonly olderCursor?: string | null
  readonly startedOver?: boolean
  readonly waits?: string
  readonly asks?: string
  readonly said?: boolean
}

interface TranscriptFeedDeps {
  readonly readOutput: (args: TranscriptReadArgs) => Promise<TranscriptReadResult>
  readonly resolveWatchPath?: (taskId: string, tab?: string) => Promise<string | null>
  readonly watchFile?: (filePath: string, onChange: () => void) => () => void
  readonly debounceMs?: number
}

interface Subscriber {
  cursor: string | null
  lastTailKey: string | null
  lastHistoryTailSig: string | null
  inFlight: boolean
  pendingAgain: boolean
  active: boolean
  readonly visitor: boolean
  readonly emit: (push: TranscriptUpdatePush) => void
}

interface WatchedTarget {
  readonly key: string
  readonly taskId: string
  readonly tab?: string
  readonly subscribers: Set<Subscriber>
  timer: ReturnType<typeof setTimeout> | null
  watchedPath: string | null
  stopWatch: (() => void) | null
  resolvingWatch: boolean
}

function targetKey(taskId: string, tab?: string): string {
  return `${taskId}::${tab ?? ""}`
}

function isSourceChanged(err: unknown): boolean {
  if (err instanceof BridgeError) return err.code === "SOURCE_CHANGED"
  if (err && typeof err === "object" && "code" in err && err.code === "SOURCE_CHANGED") return true
  return err instanceof Error && err.message.includes("SOURCE_CHANGED")
}

export class TranscriptFeed {
  private readonly targets = new Map<string, WatchedTarget>()
  private readonly debounceMs: number
  private readonly watchFile: (filePath: string, onChange: () => void) => () => void

  constructor(private readonly deps: TranscriptFeedDeps) {
    this.debounceMs = deps.debounceMs ?? DEFAULT_DEBOUNCE_MS
    this.watchFile =
      deps.watchFile ??
      ((filePath, onChange) =>
        startFileWatchTrigger({
          filePath,
          debounceMs: WATCH_DEBOUNCE_MS,
          onTrigger: onChange,
          onError: () => {},
        }))
  }

  get watchedCount(): number {
    return this.targets.size
  }

  subscribe(
    opts: {
      readonly taskId: string
      readonly tab?: string
      readonly cursor?: string | null
      readonly visitor?: boolean
    },
    emit: (push: TranscriptUpdatePush) => void,
  ): () => void {
    const key = targetKey(opts.taskId, opts.tab)
    let target = this.targets.get(key)
    if (!target) {
      target = {
        key,
        taskId: opts.taskId,
        ...(opts.tab ? { tab: opts.tab } : {}),
        subscribers: new Set(),
        timer: null,
        watchedPath: null,
        stopWatch: null,
        resolvingWatch: false,
      }
      this.targets.set(key, target)
      void this.ensureWatch(target)
    }

    const sub: Subscriber = {
      cursor: opts.cursor ?? null,
      lastTailKey: null,
      lastHistoryTailSig: null,
      inFlight: false,
      pendingAgain: false,
      active: true,
      visitor: opts.visitor === true,
      emit,
    }
    target.subscribers.add(sub)
    if (sub.cursor) void this.flushSubscriber(target, sub)

    return () => {
      if (!sub.active) return
      sub.active = false
      const current = this.targets.get(key)
      if (!current) return
      current.subscribers.delete(sub)
      if (current.subscribers.size === 0) {
        if (current.timer) clearTimeout(current.timer)
        current.stopWatch?.()
        this.targets.delete(key)
      }
    }
  }

  poke(taskId: string): void {
    for (const target of this.targets.values()) {
      if (target.taskId === taskId) this.schedule(target)
    }
  }

  close(): void {
    for (const target of this.targets.values()) {
      if (target.timer) clearTimeout(target.timer)
      target.stopWatch?.()
      for (const sub of target.subscribers) sub.active = false
      target.subscribers.clear()
    }
    this.targets.clear()
  }

  private schedule(target: WatchedTarget): void {
    if (target.timer) return
    if (this.debounceMs <= 0) {
      void this.flush(target)
      return
    }
    target.timer = setTimeout(() => {
      target.timer = null
      void this.flush(target)
    }, this.debounceMs)
    target.timer.unref?.()
  }

  private async ensureWatch(target: WatchedTarget, force = false): Promise<void> {
    if (!this.deps.resolveWatchPath) return
    if (target.resolvingWatch) return
    if (!force && target.watchedPath) return
    target.resolvingWatch = true
    try {
      const nextPath = await this.deps.resolveWatchPath(target.taskId, target.tab)
      if (!this.targets.has(target.key)) return
      if (!nextPath || nextPath === target.watchedPath) return
      target.stopWatch?.()
      target.watchedPath = nextPath
      target.stopWatch = this.watchFile(nextPath, () => this.schedule(target))
    } catch {
    } finally {
      target.resolvingWatch = false
    }
  }

  private async flush(target: WatchedTarget): Promise<void> {
    if (!this.targets.has(target.key)) return
    if (!target.watchedPath) void this.ensureWatch(target)
    await Promise.all([...target.subscribers].map((sub) => this.flushSubscriber(target, sub)))
  }

  private async flushSubscriber(target: WatchedTarget, sub: Subscriber): Promise<void> {
    if (!sub.active) return
    if (sub.inFlight) {
      sub.pendingAgain = true
      return
    }
    sub.inFlight = true
    try {
      await this.readAndEmit(target, sub)
    } finally {
      sub.inFlight = false
      if (sub.pendingAgain && sub.active && this.targets.has(target.key)) {
        sub.pendingAgain = false
        this.schedule(target)
      }
    }
  }

  private emitHistory(
    target: WatchedTarget,
    sub: Subscriber,
    history: NonNullable<TranscriptReadResult["history"]>,
    messages: readonly unknown[],
    cursor: string | null,
    extra: { reset?: boolean; olderCursor?: string | null; startedOver?: boolean } = {},
  ): void {
    sub.emit({
      taskId: target.taskId,
      ...(target.tab ? { tab: target.tab } : {}),
      ...(extra.reset ? { reset: true } : {}),
      source: "history",
      history: {
        ...(history.sessionId ? { sessionId: history.sessionId } : {}),
        messages,
        firstIndex: history.firstIndex ?? 0,
        ...(history.totalMessages !== undefined ? { totalMessages: history.totalMessages } : {}),
      },
      cursor,
      ...(extra.olderCursor !== undefined ? { olderCursor: extra.olderCursor } : {}),
      ...(extra.startedOver ? { startedOver: true } : {}),
    })
  }

  private async readIncremental(target: WatchedTarget, sub: Subscriber, base: TranscriptReadArgs): Promise<boolean> {
    if (!sub.cursor) return false
    try {
      const res = await this.deps.readOutput({ ...base, cursor: sub.cursor, source: "history" })
      if (!sub.active || res.source !== "history" || !res.history) return true
      const messages = res.history.messages ?? []
      const nextCursor = res.cursor ?? sub.cursor
      if (messages.length > 0 || nextCursor !== sub.cursor) {
        sub.cursor = nextCursor
        if (messages.length > 0) sub.lastHistoryTailSig = JSON.stringify(messages[messages.length - 1])
        this.emitHistory(target, sub, res.history, messages, nextCursor, { olderCursor: res.olderCursor })
        return true
      }
      const tailRes = await this.deps.readOutput({ ...base, source: "history", limit: 1 })
      if (!sub.active || tailRes.source !== "history" || !tailRes.history) return true
      const tailMsgs = tailRes.history.messages ?? []
      if (tailMsgs.length === 0) return true
      const sig = JSON.stringify(tailMsgs[tailMsgs.length - 1])
      if (sig === sub.lastHistoryTailSig) return true
      sub.lastHistoryTailSig = sig
      sub.pendingAgain = true
      this.emitHistory(target, sub, tailRes.history, tailMsgs, sub.cursor)
      return true
    } catch (err) {
      if (!isSourceChanged(err)) return true
      void this.ensureWatch(target, true)
      return false
    }
  }

  private async readAndEmit(target: WatchedTarget, sub: Subscriber): Promise<void> {
    const base: TranscriptReadArgs = {
      taskId: target.taskId,
      ...(target.tab ? { tab: target.tab } : {}),
      limit: PAGE_LIMIT,
      ...(sub.visitor ? { visitor: true } : {}),
    }
    if (await this.readIncremental(target, sub, base)) return

    let fresh: TranscriptReadResult
    try {
      fresh = await this.deps.readOutput(base)
    } catch {
      return
    }
    if (!sub.active) return
    if (fresh.source === "history" && fresh.history) {
      const freshMsgs = fresh.history.messages ?? []
      sub.cursor = fresh.cursor ?? null
      sub.lastTailKey = null
      sub.lastHistoryTailSig = freshMsgs.length > 0 ? JSON.stringify(freshMsgs[freshMsgs.length - 1]) : null
      void this.ensureWatch(target, true)
      this.emitHistory(target, sub, fresh.history, freshMsgs, sub.cursor, {
        reset: true,
        olderCursor: fresh.olderCursor,
        startedOver: fresh.startedOver,
      })
      return
    }
    const tail = fresh.terminal?.tail ?? []
    const tailKey = tail.join("\n")
    if (tailKey === sub.lastTailKey) return
    sub.lastTailKey = tailKey
    sub.emit({
      taskId: target.taskId,
      ...(target.tab ? { tab: target.tab } : {}),
      reset: true,
      source: "terminal",
      terminal: { tail },
      cursor: null,
      ...(fresh.startedOver ? { startedOver: true } : {}),
      ...(fresh.waits ? { waits: fresh.waits } : {}),
      ...(fresh.asks ? { asks: fresh.asks } : {}),
      ...(fresh.said !== undefined ? { said: fresh.said } : {}),
    })
  }
}

export function createBridgeTranscriptFeed(deps: {
  readonly api: BridgeApi
  readonly machineOf: (taskId: string) => string | undefined
}): TranscriptFeed {
  return new TranscriptFeed({
    readOutput(args) {
      return readBridgeOutput<TranscriptReadResult>(deps.api, args)
    },
    async resolveWatchPath(taskId, tabId) {
      if (deps.machineOf(taskId) !== undefined) return null
      if (tabId && isGroupTab(tabId)) {
        const group = groupTabSession(taskId, tabId)
        return group ? protocolEntry("claude").history.transcriptPath(group.sessionId, group.cwd) : null
      }
      let task: SerializedTask | undefined = deps.api.localTask?.(taskId)
      if (!task) {
        try {
          task = (await deps.api.rpc<{ task: SerializedTask }>("task.get", { taskId })).task
        } catch {
          return null
        }
      }
      const worktree = task.worktreePath
      if (!worktree) return null
      const tabs = readTabsSnapshot(taskId)?.tabs ?? []
      const tab = tabId ? tabs.find((t) => t.id === tabId) : canonicalEngineTab(tabs)
      const vendor = ((tab?.kind === "engine" ? tab.vendor : undefined) ?? task.vendor) as VendorId | undefined
      if (!vendor || !supportsStructuredHistory(sessionProtocol(vendor))) return null
      const reader = protocolEntry(vendor).history
      const pinnedId = tab?.kind === "engine" ? tab.sessionId : undefined
      if (pinnedId) return reader.transcriptPath(pinnedId, worktree)
      const id = await taskSessionId(reader, worktree, taskOrigin(deps.api, task), tabId ?? tab?.id)
      const left = tab?.kind === "engine" ? leftSessions(tab) : []
      return id && !left.includes(id) ? reader.transcriptPath(id, worktree) : null
    },
  })
}
