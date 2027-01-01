import { readFile } from "node:fs/promises"
import { type AttentionInboxItem, type TurnInterruption, attentionInboxItemKey } from "../contracts/contracts.ts"
import { logDaemonError, logDaemonInfo } from "../infra/crash-log.ts"
import { serialized, writeJsonAtomic } from "../infra/json-file.ts"
import { OWNER_ONLY_FILE_MODE } from "../infra/owner-only.ts"

export const AUTO_CONTINUE_WAIT_MS = 10_000
export const AUTO_CONTINUE_AT_ONCE = 3
export const DIED_AGAIN_MS = 10 * 60_000
export const STORM_WINDOW_MS = 30 * 60_000
export const STORM_AT = 3
const SAME_OUTAGE_MS = 60_000

export interface AutoContinueDeps {
  readonly path: string
  readonly enabled: () => boolean
  readonly items: () => readonly AttentionInboxItem[]
  readonly hold: (key: string, at: number) => Promise<unknown>
  readonly resume: (taskId: string, tabId: string) => Promise<boolean>
  readonly now?: () => number
  readonly waitMs?: number
  readonly timer?: (run: () => void, ms: number) => { unref?: () => void }
  readonly cancel?: (timer: unknown) => void
}

type Planned = AttentionInboxItem & {
  readonly taskId: string
  readonly tabId: string
  readonly detail: { readonly interrupted: TurnInterruption & { readonly autoAt: number } }
}

const isPlanned = (item: AttentionInboxItem): item is Planned =>
  !!item.taskId && !!item.tabId && item.detail?.interrupted?.autoAt !== undefined

const tabKey = (taskId: string, tabId: string) => `${taskId}::${tabId}`

const tagOf = (item: AttentionInboxItem) => `${attentionInboxItemKey(item)}@${item.at}`

export class AutoContinue {
  private outages: number[] = []
  private continued = new Map<string, number>()
  private outageUntil = 0
  private timer: unknown = null
  private readonly flights = new Set<Promise<void>>()
  private readonly tried = new Set<string>()
  private readonly now: () => number
  private readonly waitMs: number
  private viewed: (taskId: string) => boolean = () => false

  constructor(private readonly deps: AutoContinueDeps) {
    this.now = deps.now ?? Date.now
    this.waitMs = deps.waitMs ?? AUTO_CONTINUE_WAIT_MS
  }

  async init(): Promise<void> {
    try {
      const kept = JSON.parse(await readFile(this.deps.path, "utf8")) as {
        outages?: unknown
        continued?: unknown
      }
      const since = this.now() - STORM_WINDOW_MS
      if (Array.isArray(kept.outages))
        this.outages = kept.outages.filter((at): at is number => typeof at === "number" && at > since)
      for (const [key, at] of Object.entries((kept.continued as Record<string, unknown> | undefined) ?? {}))
        if (typeof at === "number" && this.now() - at < DIED_AGAIN_MS) this.continued.set(key, at)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") logDaemonError("auto-continue-load", err)
    }
    this.wake(this.waitMs)
  }

  enabled(): boolean {
    return this.deps.enabled()
  }

  watch(viewed: (taskId: string) => boolean): void {
    this.viewed = viewed
  }

  plan(taskId: string, tabId: string, cut: TurnInterruption, held?: string): TurnInterruption {
    if (!this.deps.enabled() || held === "rate_limited") return cut
    const now = this.now()
    const storm = cut.reason === "restart" && this.outage(now) >= STORM_AT
    if (held === "permission_needed") return { ...cut, stays: "asking" }
    if (now - (this.continued.get(tabKey(taskId, tabId)) ?? Number.NEGATIVE_INFINITY) < DIED_AGAIN_MS)
      return { ...cut, stays: "again" }
    return storm ? { ...cut, stays: "storm" } : { ...cut, autoAt: now + this.waitMs }
  }

  finished(taskId: string, tabId: string): void {
    if (this.continued.delete(tabKey(taskId, tabId))) void this.save()
  }

  wake(floor = 0): void {
    if (this.timer !== null) (this.deps.cancel ?? clearTimeout)(this.timer as never)
    this.timer = null
    const waiting = this.waiting()
    if (waiting.length === 0 || this.flights.size >= AUTO_CONTINUE_AT_ONCE) return
    const first = Math.min(...waiting.map((item) => item.detail.interrupted.autoAt))
    const timer = (this.deps.timer ?? setTimeout)(() => void this.run(), Math.max(floor, first - this.now()))
    if (typeof timer === "object") timer.unref?.()
    this.timer = timer
  }

  async run(): Promise<void> {
    this.start()
    while (this.flights.size > 0) await Promise.all(this.flights)
  }

  private outage(now: number): number {
    if (now >= this.outageUntil) {
      this.outages = [...this.outages.filter((at) => now - at < STORM_WINDOW_MS), now]
      void this.save()
    }
    this.outageUntil = now + SAME_OUTAGE_MS
    return this.outages.length
  }

  private waiting(): Planned[] {
    const planned = this.deps.items().filter(isPlanned)
    const tags = new Set(planned.map(tagOf))
    for (const tag of this.tried) if (!tags.has(tag)) this.tried.delete(tag)
    return planned.filter((item) => !this.tried.has(tagOf(item)))
  }

  private start(): void {
    const now = this.now()
    const due = this.waiting()
      .filter((item) => item.detail.interrupted.autoAt <= now)
      .sort(
        (a, b) =>
          Number(this.viewed(b.taskId)) - Number(this.viewed(a.taskId)) ||
          b.detail.interrupted.stoppedAt - a.detail.interrupted.stoppedAt,
      )
    for (const item of due.slice(0, Math.max(0, AUTO_CONTINUE_AT_ONCE - this.flights.size))) {
      this.tried.add(tagOf(item))
      const flight: Promise<void> = this.one(item).finally(() => {
        this.flights.delete(flight)
        this.start()
      })
      this.flights.add(flight)
    }
    this.wake()
  }

  private async one(item: Planned): Promise<void> {
    const { taskId, tabId } = item
    const hold = () =>
      this.deps.hold(attentionInboxItemKey(item), item.at).catch((err) => logDaemonError("auto-continue-hold", err))
    if (!this.deps.enabled()) return void (await hold())
    const ok = await this.deps.resume(taskId, tabId).catch((err) => {
      logDaemonError("auto-continue", err)
      return false
    })
    logDaemonInfo("auto-continue", `${taskId}/${tabId} ${ok ? "continued" : "left for the person"}`)
    if (ok) {
      this.continued.set(tabKey(taskId, tabId), this.now())
      await this.save()
    }
    await hold()
  }

  private async save(): Promise<void> {
    const now = this.now()
    for (const [key, at] of this.continued) if (now - at >= DIED_AGAIN_MS) this.continued.delete(key)
    const body = { version: 1, outages: this.outages, continued: Object.fromEntries(this.continued) }
    await serialized(this.deps.path, () => writeJsonAtomic(this.deps.path, body, { mode: OWNER_ONLY_FILE_MODE })).catch(
      (err) => logDaemonError("auto-continue-save", err),
    )
  }
}
