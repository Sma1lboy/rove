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
} from "../contracts/contracts.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { serialized } from "../infra/json-file.ts"
import type { DaemonEventBus } from "../runtime/event-bus.ts"
import { type StatusMarks, readStore, writeStore } from "./inbox/attention-inbox-file.ts"

export interface RestoredSession {
  readonly taskId: string
  readonly tabId: string
  readonly generation: string
}

export const MAX_EPISODES = 500

const MOVED_ON: ReadonlySet<EngineActivityKind> = new Set(["session-start", "session-end", "turn-interrupted"])

const CUT_STATE = { engine_exit: "dead", restart: "restored", limit: "rate_limited" } as const

export const RESUME_CLAIM_MS = 3 * 60_000

const markKey = (taskId: string, tabId: string) => `${taskId}::${tabId}`

const screenKey = (taskId: string, tabId: string) => `${markKey(taskId, tabId)}::screen`

export type InboxAction = "read" | "later" | "restore" | "handle" | "resume" | "resumeFailed" | "hold"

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

export class AttentionInboxStore {
  private readonly items = new Map<string, AttentionInboxItem>()
  private restoresSeen = new Set<string>()
  private statusMark = 0
  private statusMarks: StatusMarks = new Map()
  private statusMarksAtBoot: StatusMarks = new Map()
  private screensAtBoot = new Set<string>()
  private projection: () => AttentionInboxItem[] = () => []
  private hidden: (taskId: string) => boolean = () => false
  private restoresQuiet: () => boolean = () => false
  private loaded = false
  private readonly beforeDeath = new Map<string, { readonly at: number; readonly state: string }>()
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
      const { items, restoresSeen, statusMark, statusMarks } = await readStore(this.path)
      this.items.clear()
      for (const item of items) this.items.set(attentionInboxItemKey(item), item)
      this.restoresSeen = new Set(restoresSeen)
      this.statusMark = statusMark
      this.statusMarks = this.statusMarksAtBoot = statusMarks
      this.screensAtBoot = new Set([...statusMarks.keys()].filter((key) => key.endsWith("::screen")))
      this.loaded = true
      this.publish()
    })
  }

  takenBeforeBoot(taskId: string, tabId: string, at: number): boolean {
    return at <= (this.statusMarksAtBoot.get(markKey(taskId, tabId)) ?? this.statusMark)
  }

  settledBeforeBoot(taskId: string, tabId: string, at: number): boolean {
    return this.takenBeforeBoot(taskId, tabId, at) && !this.held(taskId, tabId)
  }

  held(taskId: string, tabId: string): AttentionInboxItem | undefined {
    const item = this.items.get(attentionInboxItemKey({ taskId, tabId }))
    return item?.movedOn ? undefined : item
  }

  heldState(taskId: string, tabId: string): string | undefined {
    const item = this.held(taskId, tabId)
    const before = this.beforeDeath.get(attentionInboxItemKey({ taskId, tabId }))
    return item && before?.at === item.at ? before.state : item?.state
  }

  screenHandledBeforeBoot(taskId: string, tabId: string): boolean {
    return this.screensAtBoot.has(screenKey(taskId, tabId)) && !this.held(taskId, tabId)
  }

  async noteScreen(taskId: string, tabId: string, asking: boolean): Promise<void> {
    const key = screenKey(taskId, tabId)
    this.screensAtBoot.delete(key)
    await this.enqueue(async () => {
      if (!this.loaded || this.statusMarks.has(key) === asking) return
      const marks = new Map(this.statusMarks)
      if (asking) marks.set(key, this.now())
      else marks.delete(key)
      this.statusMarks = marks
      this.staged.write = true
    })
  }

  snapshot(): AttentionInboxItem[] {
    return [...this.items.values(), ...this.projection()]
      .filter((item) => item.taskId === null || !this.hidden(item.taskId))
      .sort(compareItems)
  }

  setRestoresQuiet(quiet: () => boolean): void {
    this.restoresQuiet = quiet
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
      if (kind === "turn-start" || (kind === "turn-interrupted" && prior?.state === "permission_needed")) {
        if (!next.delete(key)) return
      } else if (MOVED_ON.has(kind)) {
        if (!prior || prior.movedOn) return
        next.set(key, { ...prior, movedOn: true })
      } else {
        const state = stateFor(kind, detail)
        if (!state || (prior?.at === at && prior.state === state)) return
        const cut = kind === "awaiting-input" ? keepingCut(prior, detail) : detail
        const [ownTab, pane] = tabId?.split("::") ?? []
        const kept = pane ? { ...cut, pane } : cut
        next.delete(key)
        next.set(key, {
          taskId,
          tabId: ownTab ?? null,
          state,
          ...(kept ? { detail: kept } : {}),
          unread: true,
          at,
        })
      }
      await this.commit(next)
    })
  }

  async claimStatus(taskId: string, tabId: string, at: number): Promise<void> {
    await this.enqueue(async () => {
      if (this.loaded && this.mark(taskId, tabId, at)) this.staged.write = true
    })
  }

  private mark(taskId: string, tabId: string, at: number): boolean {
    const key = markKey(taskId, tabId)
    if (at <= (this.statusMarks.get(key) ?? 0)) return false
    this.statusMarks = new Map(this.statusMarks).set(key, at)
    return true
  }

  async recordEngineDeath(taskId: string, tabId: string, detail: EngineActivityDetail, at: number): Promise<void> {
    await this.enqueue(async () => {
      const key = attentionInboxItemKey({ taskId, tabId })
      const next = new Map(this.items)
      const kept = keepingCut(next.get(key), detail)
      const was = this.heldState(taskId, tabId)
      if (was && was !== "dead") this.beforeDeath.set(key, { at, state: was })
      const state = kept?.interrupted?.stays === "asking" ? "permission_needed" : "dead"
      next.delete(key)
      next.set(key, { taskId, tabId, state, detail: kept, unread: true, at })
      this.mark(taskId, tabId, at)
      await this.commit(next)
    })
  }

  async recordInterrupted(taskId: string, tabId: string, interrupted: TurnInterruption, at: number): Promise<void> {
    await this.enqueue(async () => {
      const key = attentionInboxItemKey({ taskId, tabId })
      const next = new Map(this.items)
      const prior = next.get(key)
      next.delete(key)
      const state = interrupted.stays === "asking" ? "permission_needed" : CUT_STATE[interrupted.reason]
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
      for (const { taskId, tabId } of this.restoresQuiet() ? [] : fresh) {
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

  async update(
    key: string,
    at: number,
    action: InboxAction,
    needs?: string,
    error?: string,
  ): Promise<AttentionInboxItem | null> {
    return this.enqueue(async () => {
      const item = this.items.get(key)
      if (!item || item.state === "decision_needed") return null
      if (item.at !== at && action !== "resumeFailed") return null
      if (action === "resume" || action === "resumeFailed" || action === "hold")
        return await this.claimResume(key, item, action, needs, error)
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
    action: "resume" | "resumeFailed" | "hold",
    needs: string | undefined,
    error: string | undefined,
  ): Promise<AttentionInboxItem | null> {
    const cut = item.detail?.interrupted
    if (!cut) return null
    if (action === "hold" && cut.autoAt === undefined) return null
    const { resumingAt, needs: _answered, autoAt: _planned, error: _said, ...idle } = cut
    if (action === "resume" && resumingAt !== undefined && this.now() - resumingAt < RESUME_CLAIM_MS) return null
    const interrupted =
      action === "resume"
        ? { ...idle, resumingAt: this.now() }
        : action === "hold"
          ? { ...idle, ...(resumingAt === undefined ? {} : { resumingAt }) }
          : { ...idle, ...(needs === undefined ? {} : { needs }), ...(error ? { error: error.slice(0, 240) } : {}) }
    const next = new Map(this.items)
    next.set(key, { ...item, unread: action === "hold" ? item.unread : false, detail: { ...item.detail, interrupted } })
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

  async dropClosedTabs(taskId: string, openTabs: ReadonlySet<string>): Promise<void> {
    await this.enqueue(async () => {
      const kept = [...this.items].filter(
        ([, item]) =>
          item.taskId !== taskId ||
          !(item.detail?.interrupted || item.state === "permission_needed") ||
          !item.tabId ||
          openTabs.has(item.tabId),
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
      const marks = new Map([...this.statusMarks].filter(([key]) => !key.startsWith(`${taskId}::`)))
      if (!changed && marks.size === this.statusMarks.size) return
      this.statusMarks = marks
      await this.commit(next)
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
    const before = { items: [...this.items], restoresSeen: this.restoresSeen, statusMarks: this.statusMarks }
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
        await writeStore(this.path, [...this.items.values()], this.restoresSeen, this.statusMark, this.statusMarks)
      } catch (err) {
        this.items.clear()
        for (const [key, item] of before.items) this.items.set(key, item)
        this.restoresSeen = before.restoresSeen
        this.statusMarks = before.statusMarks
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
