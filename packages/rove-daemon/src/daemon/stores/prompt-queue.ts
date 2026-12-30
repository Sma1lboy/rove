import { createHash } from "node:crypto"
import { setTimeout as sleep } from "node:timers/promises"
import type { LookedTab } from "../activity/activity-observer.ts"
import type { TaskActivityState } from "../contracts/attention-contracts.ts"
import type { QueueAuthor } from "../contracts/participant-contracts.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import type { DaemonEventBus } from "../runtime/event-bus.ts"
import { loadQueue, saveQueue } from "./prompt-queue-file.ts"
import {
  COMMANDS,
  DRAFT,
  type EngineRestart,
  IN_FLIGHT_MS,
  letsPass,
  markHeld,
  takesSwitch,
} from "./prompt-queue-switch.ts"
import type { TabsChangedPayload } from "./tabs-store.ts"

export const UNSURE = "unsure"
export const ASIDE = "aside"
export const DROPPED = "dropped"
export type QueueWait =
  | "turn"
  | "answer"
  | "limit"
  | "line"
  | "engine"
  | "sending"
  | "rest"
  | "quiet"
  | typeof DRAFT
  | typeof COMMANDS
  | typeof UNSURE
  | typeof ASIDE

export interface QueuedPrompt {
  readonly id: string
  readonly taskId: string
  readonly tabId: string
  readonly text: string
  readonly expectReport: boolean
  readonly notice?: true
  readonly at: number
  readonly lastError?: string
  readonly unsure?: true
  readonly aside?: true
  readonly restart?: EngineRestart
  readonly by?: QueueAuthor
}

export type QueueRow = QueuedPrompt & { readonly waits: QueueWait }

export type QueueAddResult =
  | { readonly queued: false }
  | { readonly queued: true; readonly item: QueuedPrompt; readonly position: number }

export type QueueEditResult =
  | { readonly edited: true; readonly item: QueuedPrompt }
  | { readonly edited: false; readonly reason: "not-found" | "pasting" | "not-yours" | typeof UNSURE }

export type QueueCancelResult =
  | { readonly cancelled: true }
  | { readonly cancelled: false; readonly reason: "not-found" | "pasting" }

export type QueueSendResult =
  | { readonly sending: true }
  | { readonly sending: false; readonly reason: "not-found" | "pasting" | QueueWait }

export type QueueDeliver = (item: QueuedPrompt) => Promise<string | null>

const BUSY: ReadonlySet<TaskActivityState> = new Set(["running", "permission_needed", "rate_limited"])
const DONE: ReadonlySet<TaskActivityState> = new Set(["turn_complete", "idle"])
const STOPPED: ReadonlySet<TaskActivityState> = new Set(["error", "dead"])

const keyOf = (taskId: string, tabId: string): string => `${taskId}::${tabId}`
export const SETTLE_MS = 1500

interface TabReading {
  readonly state: TaskActivityState
  readonly at: number
  readonly unconfirmed: boolean
}

const CLOSE_WAIT_MS = 3_000

export class PromptQueue {
  private items: QueuedPrompt[] = []
  private readonly owed = new Set<string>()
  private readonly gone = new Set<string>()
  private readonly landing = new Set<Promise<unknown>>()
  private closed = false
  private readonly last = new Map<string, TabReading>()
  private readonly handing = new Set<string>()
  private readonly pasting = new Set<string>()
  private readonly endedMeanwhile = new Set<string>()
  private readonly byHand = new Map<string, string>()
  private readonly sentAt = new Map<string, number>()
  private seq = 1
  private changed: () => void = () => {}
  private readonly off: () => void

  constructor(
    bus: Pick<DaemonEventBus, "onPublish">,
    private readonly stateOf: (taskId: string, tabId: string) => TaskActivityState | undefined,
    private readonly deliver: QueueDeliver,
    private readonly now: () => number = Date.now,
    private readonly settle: () => Promise<void> = () => sleep(SETTLE_MS),
    private readonly answeredAt: (taskId: string, tabId: string) => number | undefined = () => undefined,
    private readonly path?: string,
    private readonly turnOpen: (taskId: string, tabId: string) => boolean = () => false,
  ) {
    if (path) this.recover(path)
    this.off = bus.onPublish((event) => {
      if (event.channel === "tabs.changed") this.forgetClosed(event.payload as TabsChangedPayload)
      if (event.channel !== "engine-state") return
      const p = event.payload as { taskId?: unknown; tabId?: unknown; state?: unknown }
      if (
        typeof p.taskId === "string" &&
        typeof p.tabId === "string" &&
        !p.tabId.includes("::") &&
        typeof p.state === "string"
      )
        this.observe(p.taskId, p.tabId, p.state as TaskActivityState)
    })
  }

  add(input: {
    taskId: string
    tabId: string
    text: string
    expectReport?: boolean
    notice?: boolean
    atMenu?: boolean
    restart?: EngineRestart
    held?: true | typeof DRAFT | typeof COMMANDS
    by?: QueueAuthor
  }): QueueAddResult {
    const waiting = this.forTab(input.taskId, input.tabId)
    const ahead = waiting.filter((item) => !letsPass(item) && (input.by || !item.by || !item.lastError)).length
    const state = this.stateOf(input.taskId, input.tabId)
    const open = this.unfinished(input.taskId, input.tabId)
    const blocked = state !== undefined && BUSY.has(state) && !(input.restart && takesSwitch(state))
    const rests = !input.atMenu && !open && !blocked
    const free = ahead === 0 && rests
    if (free && !input.by && !input.held && !waiting.some(letsPass)) return { queued: false }
    const tail = waiting.at(-1)
    if (input.notice && tail?.notice && !this.pasting.has(tail.id)) {
      const item: QueuedPrompt = { ...tail, text: `${tail.text}\n${input.text}` }
      this.keep(this.items.map((i) => (i.id === tail.id ? item : i)))
      return { queued: true, item, position: ahead }
    }
    const old = input.restart && waiting.find((i) => i.restart && !this.pasting.has(i.id))
    const item: QueuedPrompt = {
      id: `q-${this.seq++}`,
      taskId: input.taskId,
      tabId: input.tabId,
      text: input.text,
      expectReport: input.expectReport === true,
      ...(input.notice ? { notice: true as const } : {}),
      ...(input.restart ? { restart: { ...old?.restart, ...input.restart } } : {}),
      ...(input.by ? { by: input.by } : {}),
      ...(typeof input.held === "string" ? { lastError: input.held } : {}),
      at: this.now(),
    }
    const rest = this.items.filter((i) => i !== old)
    const first = item.restart ? rest.findIndex((i) => waiting.includes(i) && !this.pasting.has(i.id)) : -1
    this.keep(rest.toSpliced(first < 0 ? rest.length : first, 0, item))
    const unreported = input.atMenu && !this.menuReported(input.taskId, input.tabId)
    if (open || unreported || typeof input.held === "string") this.owed.add(keyOf(input.taskId, input.tabId))
    if (state !== undefined) {
      const key = keyOf(input.taskId, input.tabId)
      if (this.last.get(key)?.state !== state) this.last.set(key, { state, at: this.now(), unconfirmed: false })
    }
    if (input.held ? input.held === true && rests : free) this.start(input.taskId, input.tabId, true)
    return { queued: true, item, position: this.forTab(input.taskId, input.tabId).indexOf(item) + 1 }
  }

  dropFrom(authors: ReadonlySet<string>): void {
    const left = this.items.filter((item) => !item.by || !authors.has(item.by.id) || this.pasting.has(item.id))
    if (left.length !== this.items.length) this.settled(left)
  }

  list(taskId?: string): readonly QueuedPrompt[] {
    return taskId ? this.items.filter((i) => i.taskId === taskId) : this.items
  }

  cancel(id: string): QueueCancelResult {
    if (this.pasting.has(id)) return { cancelled: false, reason: "pasting" }
    if (!this.items.some((i) => i.id === id)) return { cancelled: false, reason: "not-found" }
    this.keep(this.items.filter((i) => i.id !== id))
    return { cancelled: true }
  }

  sendNow(id: string): QueueSendResult {
    const row = this.rows().find((item) => item.id === id)
    if (!row) return { sending: false, reason: "not-found" }
    if (this.pasting.has(id)) return { sending: false, reason: "pasting" }
    if (row.waits !== "quiet" && row.waits !== "rest") return { sending: false, reason: row.waits }
    const key = keyOf(row.taskId, row.tabId)
    this.byHand.set(key, id)
    this.owed.delete(key)
    this.changed()
    this.start(row.taskId, row.tabId)
    return { sending: true }
  }

  setAside(taskId: string, tabId: string): readonly QueuedPrompt[] {
    const own = this.forTab(taskId, tabId).filter(
      (item) =>
        !item.notice && !item.restart && !item.by && !this.pasting.has(item.id) && !item.text.startsWith("[ROVE"),
    )
    if (own.length > 0) this.keep(this.items.map((item) => (own.includes(item) ? { ...item, aside: true } : item)))
    return own
  }

  bringBack(ids: readonly string[]): void {
    const next = this.items.map((item) => {
      if (!item.aside || !ids.includes(item.id)) return item
      this.owed.add(keyOf(item.taskId, item.tabId))
      const { aside: _aside, ...rest } = item
      return rest
    })
    this.keep(next)
  }

  withdrawNotice(taskId: string, tabId: string, line: string): boolean {
    let withdrawn = false
    const left = this.items.flatMap((item) => {
      if (!item.notice || item.taskId !== taskId || item.tabId !== tabId || this.pasting.has(item.id)) return [item]
      const lines = item.text.split("\n")
      const kept = lines.filter((said) => said !== line)
      if (kept.length === lines.length) return [item]
      withdrawn = true
      return kept.length > 0 ? [{ ...item, text: kept.join("\n") }] : []
    })
    if (withdrawn) this.keep(left)
    return withdrawn
  }

  restUnconfirmed(taskId: string, tabId: string, answeredAt?: number): boolean {
    const reading = this.last.get(keyOf(taskId, tabId))
    if (!reading || !DONE.has(reading.state) || !reading.unconfirmed) return false
    return answeredAt === undefined || answeredAt < reading.at
  }

  settleLeft(taskId: string, tabId: string): number {
    const reading = this.last.get(keyOf(taskId, tabId))
    if (!reading || !DONE.has(reading.state)) return 0
    return Math.max(0, SETTLE_MS - (this.now() - reading.at))
  }

  private forgetClosed({ taskId, state }: TabsChangedPayload): void {
    if (!state) return
    const open = new Set(state.tabs.map((tab) => tab.id))
    for (const tabId of this.tabsOf(taskId)) if (!open.has(tabId)) this.last.delete(keyOf(taskId, tabId))
  }

  tabsOf(taskId: string): string[] {
    const prefix = `${taskId}::`
    return [...this.last.keys()].filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length))
  }

  edit(id: string, text: string): QueueEditResult {
    if (this.pasting.has(id)) return { edited: false, reason: "pasting" }
    const found = this.items.find((i) => i.id === id)
    if (!found || found.restart) return { edited: false, reason: "not-found" }
    if (found.by) return { edited: false, reason: "not-yours" }
    if (found.unsure) return { edited: false, reason: UNSURE }
    const item: QueuedPrompt = { ...found, text }
    this.keep(this.items.map((i) => (i.id === id ? item : i)))
    return { edited: true, item }
  }

  rows(taskId?: string): readonly QueueRow[] {
    return this.list(taskId).map((item) => ({ ...item, waits: this.waitOf(item) }))
  }

  stamps(): ReadonlyMap<string, string> {
    const byTab = new Map<string, string[]>()
    for (const { taskId, tabId, id, text, waits, by } of this.rows()) {
      const key = keyOf(taskId, tabId)
      byTab.set(key, [...(byTab.get(key) ?? []), JSON.stringify([id, text, waits, by?.id ?? ""])])
    }
    return new Map(
      [...byTab].map(([key, rows]) => [key, createHash("sha1").update(rows.join()).digest("hex").slice(0, 12)]),
    )
  }

  onChange(listener: () => void): void {
    this.changed = listener
  }

  look(tabs: readonly LookedTab[]): void {
    const seen = new Map(tabs.map((tab) => [keyOf(tab.taskId, tab.tabId), tab]))
    this.gone.clear()
    for (const { taskId, tabId } of [...this.items]) {
      const key = keyOf(taskId, tabId)
      const tab = seen.get(key)
      if (!tab || tab.engine === null) this.gone.add(key)
      if (!tab?.engine || !this.owed.has(key)) continue
      const state = this.stateOf(taskId, tabId)
      if (state && takesSwitch(state) && this.forTab(taskId, tabId)[0]?.restart) {
        this.owed.delete(key)
        this.start(taskId, tabId)
        continue
      }
      const rests = state === undefined ? tab.status === "idle" || tab.status === "done" : DONE.has(state)
      if (rests && !this.turnOpen(taskId, tabId) && this.owed.delete(key)) this.start(taskId, tabId, true)
    }
    if (this.items.length > 0) this.changed()
  }

  async close(): Promise<void> {
    this.off()
    this.closed = true
    if (this.pasting.size === 0) return
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([
      Promise.all(this.landing),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, CLOSE_WAIT_MS)
      }),
    ])
    clearTimeout(timer)
  }

  private keep(next: QueuedPrompt[]): void {
    this.write(next)
    this.items = next
  }

  private write(items: readonly QueuedPrompt[]): void {
    this.changed()
    if (this.path) saveQueue(this.path, { seq: this.seq, items, pasting: [...this.pasting], asking: this.asking() })
  }

  private asking(): string[] {
    const keys = new Set(this.items.map((item) => keyOf(item.taskId, item.tabId)))
    return [...keys].filter((key) => {
      const reading = this.last.get(key)
      return reading?.state === "permission_needed" || reading?.unconfirmed === true
    })
  }

  private settled(next: QueuedPrompt[]): void {
    this.items = next
    try {
      this.write(next)
    } catch (err) {
      logDaemonError("prompt-queue-save", err)
    }
  }

  private recover(path: string): void {
    const saved = loadQueue(path)
    this.seq = saved.seq
    this.items = saved.items.map((item) =>
      saved.pasting.includes(item.id) && !item.restart ? { ...item, unsure: true } : item,
    )
    for (const item of this.items) this.owed.add(keyOf(item.taskId, item.tabId))
    for (const key of saved.asking)
      this.last.set(key, { state: "permission_needed", at: this.now(), unconfirmed: false })
    if (saved.pasting.length > 0) this.settled(this.items)
  }

  private menuReported(taskId: string, tabId: string): boolean {
    return this.stateOf(taskId, tabId) === "permission_needed"
  }

  private waitOf(item: QueuedPrompt): QueueWait {
    if (item.unsure) return UNSURE
    if (item.aside) return ASIDE
    if (letsPass(item)) return COMMANDS
    if (this.pasting.has(item.id)) return item.restart && item.lastError === DRAFT ? DRAFT : "sending"
    if (this.forTab(item.taskId, item.tabId).find((i) => !letsPass(i))?.id !== item.id) return "line"
    const key = keyOf(item.taskId, item.tabId)
    const state = this.stateOf(item.taskId, item.tabId)
    if ((state ?? this.last.get(key)?.state) === "permission_needed") return "answer"
    if (state === "rate_limited" && !item.restart) return "limit"
    if (state === "running") return "turn"
    if (this.byHand.get(key) === item.id) return "sending"
    if (this.gone.has(key)) return "engine"
    if (this.restUnconfirmed(item.taskId, item.tabId, this.answeredAt(item.taskId, item.tabId))) return "answer"
    if (item.lastError === "awaiting-permission") return "answer"
    if (item.lastError === DRAFT || item.lastError === COMMANDS) return item.lastError
    if (state !== undefined && STOPPED.has(state)) return "engine"
    if (item.lastError !== undefined && item.lastError !== "busy") return "engine"
    return state !== undefined && this.unfinished(item.taskId, item.tabId) ? "quiet" : "rest"
  }

  private unfinished(taskId: string, tabId: string): boolean {
    const state = this.stateOf(taskId, tabId)
    return (state === undefined || state === "idle") && this.turnOpen(taskId, tabId)
  }

  private forTab(taskId: string, tabId: string): QueuedPrompt[] {
    return this.items.filter((i) => i.taskId === taskId && i.tabId === tabId && !i.unsure && !i.aside)
  }

  private observe(taskId: string, tabId: string, state: TaskActivityState): void {
    const key = keyOf(taskId, tabId)
    if (state !== "idle") this.sentAt.delete(key)
    const prev = this.last.get(key)
    const answered =
      prev?.state === "permission_needed" && (this.answeredAt(taskId, tabId) ?? Number.NEGATIVE_INFINITY) >= prev.at
    const unconfirmed =
      DONE.has(state) &&
      ((prev?.state === "permission_needed" && !answered) ||
        (prev !== undefined && DONE.has(prev.state) && prev.unconfirmed))
    const asked = this.asking().includes(key)
    this.last.set(key, { state, at: this.now(), unconfirmed })
    if (this.asking().includes(key) !== asked) this.settled(this.items)
    if (prev && STOPPED.has(prev.state)) this.owed.add(key)
    if (takesSwitch(state) && this.forTab(taskId, tabId)[0]?.restart) this.start(taskId, tabId)
    if (!DONE.has(state)) return
    const owed = this.owed.delete(key)
    const ended = prev?.state === "running" || answered
    if (owed || ended) this.start(taskId, tabId, !ended)
  }

  private start(taskId: string, tabId: string, unseen = false): void {
    const landing = this.handOver(taskId, tabId, unseen).catch((err) => logDaemonError("prompt-queue-hand-over", err))
    this.landing.add(landing)
    void landing.finally(() => this.landing.delete(landing))
  }

  private async handOver(taskId: string, tabId: string, unseen: boolean): Promise<void> {
    const key = keyOf(taskId, tabId)
    if (this.forTab(taskId, tabId).some((item) => this.pasting.has(item.id))) this.endedMeanwhile.add(key)
    if (!this.forTab(taskId, tabId)[0] || this.handing.has(key)) return
    this.handing.add(key)
    try {
      let resting: string | undefined
      do {
        resting = this.forTab(taskId, tabId)[0]?.id
        await this.settle()
      } while (this.forTab(taskId, tabId)[0]?.restart && this.forTab(taskId, tabId)[0]?.id !== resting)
      const line = this.forTab(taskId, tabId)
      const front = line.find((item) => !letsPass(item))
      const asked = front !== undefined && this.byHand.get(key) === front.id
      const head = asked ? front : line[0]
      if (!head || this.closed) return
      this.byHand.delete(key)
      const flying = line.some((item) => item.restart) && this.inFlight(key)
      if (!asked && (flying || (unseen ? this.turnOpen(taskId, tabId) : this.unfinished(taskId, tabId)))) {
        this.owed.add(key)
        this.changed()
        return
      }
      const error = await this.hand(head, key)
      if (!head.restart || error !== COMMANDS || this.closed || !this.resting(taskId, tabId)) return
      const next = this.forTab(taskId, tabId).find((item) => !letsPass(item))
      if (next) await this.hand(next, key)
    } finally {
      this.byHand.delete(key)
      this.handing.delete(key)
      if (this.endedMeanwhile.delete(key)) this.start(taskId, tabId)
    }
  }

  private inFlight(key: string): boolean {
    return this.now() - (this.sentAt.get(key) ?? Number.NEGATIVE_INFINITY) < IN_FLIGHT_MS
  }

  private resting(taskId: string, tabId: string): boolean {
    const state = this.stateOf(taskId, tabId)
    return (state === undefined || DONE.has(state)) && !this.turnOpen(taskId, tabId)
  }

  private async hand(head: QueuedPrompt, key: string): Promise<string | null> {
    this.pasting.add(head.id)
    try {
      this.write(this.items)
    } catch (err) {
      this.pasting.delete(head.id)
      this.owed.add(key)
      throw err
    }
    const error = await this.deliver(head)
      .catch((err: unknown) => (err instanceof Error ? err.message : String(err)))
      .finally(() => this.pasting.delete(head.id))
    if (!head.restart && (error === null || error === UNSURE)) this.sentAt.set(key, this.now())
    if (error === null || error === DROPPED) {
      if (head.restart || error === DROPPED) this.endedMeanwhile.add(key)
      this.settled(this.items.filter((i) => i.id !== head.id))
      return error
    }
    const failed = head.restart && error.startsWith(`${UNSURE}:`) ? error.slice(UNSURE.length + 1) : undefined
    const unsure = error === UNSURE || failed !== undefined
    if (unsure) this.endedMeanwhile.add(key)
    else if (error !== "awaiting-permission" || !this.menuReported(head.taskId, head.tabId)) this.owed.add(key)
    if (head.restart && !unsure) this.settled(markHeld(this.items, head, error))
    else {
      const mark = unsure ? { unsure: true as const, ...(failed && { lastError: failed }) } : { lastError: error }
      this.settled(this.items.map((i) => (i.id === head.id ? { ...i, ...mark } : i)))
    }
    return error
  }
}
