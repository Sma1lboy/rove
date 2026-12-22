import { readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { ROVE_STATE_DIR_BASENAME, readRoveHomeDirEnv } from "../../compat-env.ts"
import {
  type AttentionInboxItem,
  type AttentionInboxState,
  type EngineActivityDetail,
  type EngineActivityKind,
  type TurnInterruption,
  attentionInboxItemKey,
  isAttentionInboxState,
  isRoutineInboxState,
} from "../contracts/contracts.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { serialized, writeJsonAtomic } from "../infra/json-file.ts"
import type { DaemonEventBus } from "../runtime/event-bus.ts"

interface AttentionInboxFile {
  readonly version: 1
  readonly items: AttentionInboxItem[]
  readonly restoresSeen?: string[]
  readonly statusMark?: number
}

export interface RestoredSession {
  readonly taskId: string
  readonly tabId: string
  readonly generation: string
}

export const MAX_EPISODES = 500

// Longer than a revive plus a delivery can take; after it a claim whose client died may be taken again.
export const RESUME_CLAIM_MS = 3 * 60_000

export type InboxAction = "read" | "later" | "restore" | "handle" | "resume" | "resumeFailed"

const keepingCut = (prior: AttentionInboxItem | undefined, detail: EngineActivityDetail | undefined) => {
  const interrupted = prior?.detail?.interrupted
  return interrupted ? { ...detail, interrupted } : detail
}

export function defaultAttentionInboxPath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "attention-inbox.json")
}

function stateFor(kind: EngineActivityKind, detail?: EngineActivityDetail): AttentionInboxState | null {
  if (kind === "turn-complete") return "turn_complete"
  if (kind === "awaiting-input") return "permission_needed"
  if (kind !== "turn-failed") return null
  return detail?.failure === "rate_limit" ? "rate_limited" : "error"
}

function normalizeItem(value: unknown): AttentionInboxItem | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const item = value as Partial<AttentionInboxItem>
  const taskless = item.taskId === null || item.taskId === undefined
  if (taskless ? !isRoutineInboxState(item.state) : typeof item.taskId !== "string" || item.taskId.length === 0) {
    return null
  }
  if (item.tabId !== null && typeof item.tabId !== "string") return null
  if (!isAttentionInboxState(item.state)) return null
  if (typeof item.at !== "number" || !Number.isFinite(item.at)) return null
  return {
    taskId: taskless ? null : (item.taskId as string),
    tabId: item.tabId,
    state: item.state,
    ...(item.detail ? { detail: item.detail } : {}),
    ...(item.later === true ? { later: true } : {}),
    unread: item.unread !== false,
    at: item.at,
  }
}

async function readStore(
  path: string,
): Promise<{ items: AttentionInboxItem[]; restoresSeen: string[]; statusMark: number }> {
  const empty = { items: [], restoresSeen: [], statusMark: 0 }
  try {
    const parsed = JSON.parse(await readFile(path, "utf8")) as Partial<AttentionInboxFile>
    if (!Array.isArray(parsed.items)) return empty
    return {
      items: parsed.items.map(normalizeItem).filter((item): item is AttentionInboxItem => item !== null),
      restoresSeen: Array.isArray(parsed.restoresSeen)
        ? parsed.restoresSeen.filter((g): g is string => typeof g === "string")
        : [],
      statusMark: typeof parsed.statusMark === "number" && Number.isFinite(parsed.statusMark) ? parsed.statusMark : 0,
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if (code === "ENOENT" || code === "ENOTDIR") return empty
    if (code !== undefined) throw err
    logDaemonError("attention-inbox-load", err)
    return empty
  }
}

async function writeStore(
  path: string,
  items: readonly AttentionInboxItem[],
  restoresSeen: ReadonlySet<string>,
  statusMark: number,
): Promise<void> {
  const body: AttentionInboxFile = {
    version: 1,
    items: [...items],
    ...(restoresSeen.size > 0 ? { restoresSeen: [...restoresSeen] } : {}),
    ...(statusMark > 0 ? { statusMark } : {}),
  }
  await writeJsonAtomic(path, body)
}

export class AttentionInboxStore {
  private readonly items = new Map<string, AttentionInboxItem>()
  private restoresSeen = new Set<string>()
  private statusMark = 0
  private statusMarkAtBoot = 0
  private projection: () => AttentionInboxItem[] = () => []
  private hidden: (taskId: string) => boolean = () => false
  private loaded = false
  private staged = { write: false, publish: false }
  private readonly waiting: {
    readonly run: () => Promise<unknown>
    readonly resolve: (value: unknown) => void
    readonly reject: (err: unknown) => void
  }[] = []

  constructor(
    private readonly path: string,
    private readonly bus: DaemonEventBus,
    private readonly now = () => Date.now(),
    private readonly switchTitle?: (name: string, engine: string, reason: "startup" | "quota" | "recovered") => string,
    private readonly pausedTitle?: (name: string, count: number) => string,
  ) {}

  async init(): Promise<void> {
    await this.enqueue(async () => {
      const { items, restoresSeen, statusMark } = await readStore(this.path)
      this.items.clear()
      for (const item of items) this.items.set(attentionInboxItemKey(item), item)
      this.restoresSeen = new Set(restoresSeen)
      this.statusMark = this.statusMarkAtBoot = statusMark
      this.loaded = true
      this.publish()
    })
  }

  snapshot(): AttentionInboxItem[] {
    return [...this.items.values(), ...this.projection()]
      .filter((item) => item.taskId === null || !this.hidden(item.taskId))
      .sort(compareItems)
  }

  setHidden(hidden: (taskId: string) => boolean): void {
    this.hidden = hidden
  }

  setProjection(rows: () => AttentionInboxItem[]): void {
    this.projection = rows
  }

  async record(
    taskId: string,
    kind: EngineActivityKind,
    detail: EngineActivityDetail | undefined,
    tabIdInput: string | null,
    at: number = this.now(),
  ): Promise<void> {
    const tabId = tabIdInput === null || tabIdInput.length === 0 ? null : tabIdInput
    await this.enqueue(async () => {
      const key = attentionInboxItemKey({ taskId, tabId })
      const next = new Map(this.items)
      const prior = next.get(key)
      if (prior && prior.at > at) return
      if (kind === "turn-start") {
        if (!next.delete(key)) return
      } else {
        const state = stateFor(kind, detail)
        if (!state || (prior?.at === at && prior.state === state)) return
        const kept = kind === "awaiting-input" ? keepingCut(prior, detail) : detail
        next.delete(key)
        next.set(key, {
          taskId,
          tabId,
          state,
          ...(kept ? { detail: kept } : {}),
          unread: true,
          at,
        })
      }
      await this.commit(next)
    })
  }

  async claimStatus(at: number): Promise<boolean> {
    return this.enqueue(async () => {
      if (this.loaded && at > this.statusMark) {
        this.statusMark = at
        this.staged.write = true
      }
      return at > this.statusMarkAtBoot
    })
  }

  async recordEngineDeath(taskId: string, tabId: string, detail: EngineActivityDetail, at: number): Promise<void> {
    await this.enqueue(async () => {
      const key = attentionInboxItemKey({ taskId, tabId })
      const next = new Map(this.items)
      const kept = keepingCut(next.get(key), detail)
      next.delete(key)
      next.set(key, { taskId, tabId, state: "dead", detail: kept, unread: true, at })
      await this.commit(next)
    })
  }

  async recordInterrupted(taskId: string, tabId: string, interrupted: TurnInterruption, at: number): Promise<void> {
    await this.enqueue(async () => {
      const key = attentionInboxItemKey({ taskId, tabId })
      const next = new Map(this.items)
      const prior = next.get(key)
      next.delete(key)
      const state = interrupted.reason === "engine_exit" ? "dead" : "restored"
      next.set(key, { taskId, tabId, state, detail: { ...prior?.detail, interrupted }, unread: true, at })
      await this.commit(next)
    })
  }

  async recordRestored(sessions: readonly RestoredSession[]): Promise<void> {
    await this.enqueue(async () => {
      const live = new Set(sessions.map((s) => s.generation))
      const fresh = sessions.filter((s) => !this.restoresSeen.has(s.generation))
      const stale = [...this.restoresSeen].some((g) => !live.has(g))
      if (fresh.length === 0 && !stale) return
      const next = new Map(this.items)
      const gates = this.projection()
      for (const { taskId, tabId } of fresh) {
        const key = attentionInboxItemKey({ taskId, tabId })
        const prior = next.get(key)
        if (prior && (prior.later || prior.state !== "restored" || prior.detail?.interrupted)) continue
        if (gates.some((g) => g.taskId === taskId && (g.tabId === null || g.tabId === tabId))) continue
        next.set(key, { taskId, tabId, state: "restored", unread: true, at: this.now() })
      }
      await this.commit(next, live)
    })
  }

  async recordReportMissing(
    taskId: string,
    tabId: string | null,
    delivery: NonNullable<EngineActivityDetail["delivery"]>,
    note: string | undefined,
    at: number,
  ): Promise<void> {
    await this.enqueue(async () => {
      const detail: EngineActivityDetail = { delivery, ...(note ? { note } : {}) }
      const key = attentionInboxItemKey({ taskId, tabId, state: "report_missing", detail })
      const next = new Map(this.items)
      next.delete(key)
      next.set(key, { taskId, tabId, state: "report_missing", detail, unread: true, at })
      await this.commit(next)
    })
  }

  async deleteDeliveryEpisode(deliveryId: string): Promise<boolean> {
    return await this.enqueue(async () => {
      const key = attentionInboxItemKey({
        taskId: null,
        tabId: null,
        state: "report_missing",
        detail: { delivery: { id: deliveryId, cause: "turn-complete" } },
      })
      if (!this.items.has(key)) return false
      const next = new Map(this.items)
      next.delete(key)
      await this.commit(next)
      return true
    })
  }

  async markRead(taskId: string, tabId: string | null, at: number): Promise<boolean> {
    return !!(await this.update(attentionInboxItemKey({ taskId, tabId }), at, "read"))
  }

  async update(key: string, at: number, action: InboxAction): Promise<AttentionInboxItem | null> {
    return this.enqueue(async () => {
      const item = this.items.get(key)
      if (!item || item.at !== at || item.state === "decision_needed") return null
      if (action === "resume" || action === "resumeFailed") return await this.claimResume(key, item, action)
      const later = action === "read" ? item.later : action === "later"
      if (action !== "handle" && !item.unread && !!later === !!item.later) return null
      const next = new Map(this.items)
      if (action === "handle") next.delete(key)
      else next.set(key, { ...item, unread: false, later })
      await this.commit(next)
      return item
    })
  }

  private async claimResume(
    key: string,
    item: AttentionInboxItem,
    action: "resume" | "resumeFailed",
  ): Promise<AttentionInboxItem | null> {
    const cut = item.detail?.interrupted
    if (!cut) return null
    const { resumingAt, ...idle } = cut
    if (action === "resume" && resumingAt !== undefined && this.now() - resumingAt < RESUME_CLAIM_MS) return null
    const interrupted = action === "resume" ? { ...idle, resumingAt: this.now() } : idle
    const next = new Map(this.items)
    next.set(key, { ...item, unread: false, detail: { ...item.detail, interrupted } })
    await this.commit(next)
    return item
  }

  async deleteEpisode(taskId: string, tabId: string | null, at?: number): Promise<boolean> {
    return await this.enqueue(async () => {
      const key = attentionInboxItemKey({ taskId, tabId })
      const item = this.items.get(key)
      if (!item || (at !== undefined && item.at !== at)) return false
      const next = new Map(this.items)
      next.delete(key)
      await this.commit(next)
      return true
    })
  }

  async dropInterruptedExcept(taskId: string, openTabs: ReadonlySet<string>): Promise<void> {
    await this.enqueue(async () => {
      const kept = [...this.items].filter(
        ([, item]) => item.taskId !== taskId || !item.detail?.interrupted || !item.tabId || openTabs.has(item.tabId),
      )
      if (kept.length < this.items.size) await this.commit(new Map(kept))
    })
  }

  async deleteTask(taskId: string): Promise<void> {
    await this.enqueue(async () => {
      const next = new Map(this.items)
      let changed = false
      for (const [key, item] of next) {
        if (item.taskId !== taskId) continue
        next.delete(key)
        changed = true
      }
      if (changed) await this.commit(next)
    })
  }

  async deleteTaskBestEffort(taskId: string): Promise<void> {
    await this.deleteTask(taskId).catch((err) => logDaemonError("attention-inbox-task-delete", err))
  }

  notifyEngineSwitch(name: string, engine: string, reason: "startup" | "quota" | "recovered", taskId?: string) {
    this.bus.publish("notice.event", {
      title: this.switchTitle?.(name, engine, reason) ?? name,
      kind: "needs_input",
      at: this.now(),
      source: "engine",
      ...(taskId ? { taskId } : {}),
    })
  }
  notifyRoutinePause(name: string, count: number, reason: string) {
    this.bus.publish("notice.event", {
      title: this.pausedTitle?.(name, count) ?? name,
      body: reason,
      kind: "error",
      at: this.now(),
      source: "routine",
    })
  }

  async recordRoutineFailure(
    routine: { automationId: string; name: string; status: string; error?: string },
    taskId: string | null,
    at: number,
  ): Promise<void> {
    await this.enqueue(async () => {
      const detail: EngineActivityDetail = { routine }
      const key = attentionInboxItemKey({ taskId, tabId: null, state: "routine_failed", detail })
      const next = new Map(this.items)
      next.delete(key)
      next.set(key, { taskId, tabId: null, state: "routine_failed", detail, unread: true, at })
      await this.commit(next)
    })
  }

  async deleteRoutineEpisode(automationId: string, state?: AttentionInboxState): Promise<void> {
    await this.enqueue(async () => {
      const next = new Map(this.items)
      let changed = false
      for (const [key, item] of next) {
        if (item.detail?.routine?.automationId !== automationId) continue
        if (state !== undefined && item.state !== state) continue
        next.delete(key)
        changed = true
      }
      if (changed) await this.commit(next)
    })
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const done = new Promise<T>((resolve, reject) => {
      this.waiting.push({ run: operation, resolve: resolve as (value: unknown) => void, reject })
    })
    if (this.waiting.length === 1) {
      serialized(this.path, () => this.runWaiting()).catch((err) => logDaemonError("attention-inbox", err))
    }
    return done
  }

  private async runWaiting(): Promise<void> {
    const batch = this.waiting.splice(0)
    const before = { items: [...this.items], restoresSeen: this.restoresSeen, statusMark: this.statusMark }
    const settle: (() => void)[] = []
    this.staged = { write: false, publish: false }
    for (const { run, resolve, reject } of batch) {
      try {
        const value = await run()
        settle.push(() => resolve(value))
      } catch (err) {
        settle.push(() => reject(err))
      }
    }
    if (this.staged.write) {
      try {
        await writeStore(this.path, [...this.items.values()], this.restoresSeen, this.statusMark)
      } catch (err) {
        this.items.clear()
        for (const [key, item] of before.items) this.items.set(key, item)
        this.restoresSeen = before.restoresSeen
        this.statusMark = before.statusMark
        for (const { reject } of batch) reject(err)
        this.publish()
        return
      }
    }
    for (const done of settle) done()
    if (this.staged.publish) this.publish()
  }

  private async commit(
    next: ReadonlyMap<string, AttentionInboxItem>,
    restoresSeen: Set<string> = this.restoresSeen,
  ): Promise<void> {
    if (!this.loaded) throw new Error(`attention inbox never loaded (${this.path}) — refusing to overwrite it`)
    const items = [...next.values()].sort(compareItems).slice(-MAX_EPISODES)
    this.restoresSeen = restoresSeen
    this.items.clear()
    for (const item of items) this.items.set(attentionInboxItemKey(item), item)
    this.staged = { write: true, publish: true }
  }

  publish(): void {
    this.bus.publish("attention.inbox", { items: this.snapshot() })
  }
}

function compareItems(a: AttentionInboxItem, b: AttentionInboxItem): number {
  return a.at - b.at || (a.taskId ?? "").localeCompare(b.taskId ?? "") || (a.tabId ?? "").localeCompare(b.tabId ?? "")
}
