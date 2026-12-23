import type { TaskActivityState } from "../contracts/attention-contracts.ts"
import type { DaemonEventBus } from "../runtime/event-bus.ts"

export interface QueuedPrompt {
  readonly id: string
  readonly taskId: string
  readonly tabId: string
  readonly text: string
  readonly expectReport: boolean
  readonly notice?: true
  readonly at: number
  readonly lastError?: string
}

export type QueueAddResult =
  | { readonly queued: false }
  | { readonly queued: true; readonly item: QueuedPrompt; readonly position: number }

export type QueueEditResult =
  | { readonly edited: true; readonly item: QueuedPrompt }
  | { readonly edited: false; readonly reason: "not-found" | "pasting" }

export type QueueCancelResult =
  | { readonly cancelled: true }
  | { readonly cancelled: false; readonly reason: "not-found" | "pasting" }

export type QueueDeliver = (item: QueuedPrompt) => Promise<string | null>

const BUSY: ReadonlySet<TaskActivityState> = new Set(["running", "permission_needed", "rate_limited"])
const DONE: ReadonlySet<TaskActivityState> = new Set(["turn_complete", "idle"])

const keyOf = (taskId: string, tabId: string): string => `${taskId}::${tabId}`
export const SETTLE_MS = 1500

interface TabReading {
  readonly state: TaskActivityState
  readonly at: number
  readonly unconfirmed: boolean
}

export class PromptQueue {
  private items: QueuedPrompt[] = []
  private readonly last = new Map<string, TabReading>()
  private readonly handing = new Set<string>()
  private readonly pasting = new Set<string>()
  private readonly endedMeanwhile = new Set<string>()
  private seq = 1
  private readonly off: () => void

  constructor(
    bus: Pick<DaemonEventBus, "onPublish">,
    private readonly stateOf: (taskId: string, tabId: string) => TaskActivityState | undefined,
    private readonly deliver: QueueDeliver,
    private readonly now: () => number = Date.now,
    private readonly settle: () => Promise<void> = () => Bun.sleep(SETTLE_MS),
    private readonly answeredAt: (taskId: string, tabId: string) => number | undefined = () => undefined,
  ) {
    this.off = bus.onPublish((event) => {
      if (event.channel !== "engine-state") return
      const p = event.payload as { taskId?: unknown; tabId?: unknown; state?: unknown }
      if (typeof p.taskId === "string" && typeof p.tabId === "string" && typeof p.state === "string")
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
  }): QueueAddResult {
    const waiting = this.forTab(input.taskId, input.tabId)
    const ahead = waiting.length
    const state = this.stateOf(input.taskId, input.tabId)
    if (ahead === 0 && !input.atMenu && (state === undefined || !BUSY.has(state))) return { queued: false }
    const tail = waiting.at(-1)
    if (input.notice && tail?.notice && !this.pasting.has(tail.id)) {
      const item: QueuedPrompt = { ...tail, text: `${tail.text}\n${input.text}` }
      this.items = this.items.map((i) => (i.id === tail.id ? item : i))
      return { queued: true, item, position: ahead }
    }
    const item: QueuedPrompt = {
      id: `q-${this.seq++}`,
      taskId: input.taskId,
      tabId: input.tabId,
      text: input.text,
      expectReport: input.expectReport === true,
      ...(input.notice ? { notice: true as const } : {}),
      at: this.now(),
    }
    this.items = [...this.items, item]
    if (state !== undefined) {
      const key = keyOf(input.taskId, input.tabId)
      if (this.last.get(key)?.state !== state) this.last.set(key, { state, at: this.now(), unconfirmed: false })
    }
    return { queued: true, item, position: ahead + 1 }
  }

  list(taskId?: string): readonly QueuedPrompt[] {
    return taskId ? this.items.filter((i) => i.taskId === taskId) : this.items
  }

  cancel(id: string): QueueCancelResult {
    if (this.pasting.has(id)) return { cancelled: false, reason: "pasting" }
    if (!this.items.some((i) => i.id === id)) return { cancelled: false, reason: "not-found" }
    this.items = this.items.filter((i) => i.id !== id)
    return { cancelled: true }
  }

  withdrawNotice(taskId: string, tabId: string, line: string): boolean {
    let withdrawn = false
    this.items = this.items.flatMap((item) => {
      if (!item.notice || item.taskId !== taskId || item.tabId !== tabId || this.pasting.has(item.id)) return [item]
      const lines = item.text.split("\n")
      const left = lines.filter((said) => said !== line)
      if (left.length === lines.length) return [item]
      withdrawn = true
      return left.length > 0 ? [{ ...item, text: left.join("\n") }] : []
    })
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

  tabsOf(taskId: string): string[] {
    const prefix = `${taskId}::`
    return [...this.last.keys()].filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length))
  }

  edit(id: string, text: string): QueueEditResult {
    if (this.pasting.has(id)) return { edited: false, reason: "pasting" }
    const found = this.items.find((i) => i.id === id)
    if (!found) return { edited: false, reason: "not-found" }
    const item: QueuedPrompt = { ...found, text }
    this.items = this.items.map((i) => (i.id === id ? item : i))
    return { edited: true, item }
  }

  close(): void {
    this.off()
  }

  private forTab(taskId: string, tabId: string): QueuedPrompt[] {
    return this.items.filter((i) => i.taskId === taskId && i.tabId === tabId)
  }

  private observe(taskId: string, tabId: string, state: TaskActivityState): void {
    const key = keyOf(taskId, tabId)
    const prev = this.last.get(key)
    const answered =
      prev?.state === "permission_needed" && (this.answeredAt(taskId, tabId) ?? Number.NEGATIVE_INFINITY) >= prev.at
    const unconfirmed =
      DONE.has(state) &&
      ((prev?.state === "permission_needed" && !answered) ||
        (prev !== undefined && DONE.has(prev.state) && prev.unconfirmed))
    this.last.set(key, { state, at: this.now(), unconfirmed })
    if ((prev?.state === "running" || answered) && DONE.has(state)) void this.handOver(taskId, tabId)
  }

  private async handOver(taskId: string, tabId: string): Promise<void> {
    const key = keyOf(taskId, tabId)
    if (this.forTab(taskId, tabId).some((item) => this.pasting.has(item.id))) this.endedMeanwhile.add(key)
    if (!this.forTab(taskId, tabId)[0] || this.handing.has(key)) return
    this.handing.add(key)
    try {
      await this.settle()
      const head = this.forTab(taskId, tabId)[0]
      if (!head) return
      this.pasting.add(head.id)
      const error = await this.deliver(head)
        .catch((err: unknown) => (err instanceof Error ? err.message : String(err)))
        .finally(() => this.pasting.delete(head.id))
      if (error === null) this.items = this.items.filter((i) => i.id !== head.id)
      else this.items = this.items.map((i) => (i.id === head.id ? { ...i, lastError: error } : i))
    } finally {
      this.handing.delete(key)
      if (this.endedMeanwhile.delete(key)) void this.handOver(taskId, tabId)
    }
  }
}
