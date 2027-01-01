import { logDaemonError } from "../infra/crash-log.ts"
import type { DaemonEventBus } from "../runtime/event-bus.ts"
import { type SharedTabs, type TabOp, applyTabOps, releaseOrdinals, reserveOrdinals } from "./tabs-ops.ts"

export interface TabsPersistence {
  load(): Record<string, SharedTabs>
  save(changes: Readonly<Record<string, SharedTabs | null>>): void
}

export interface TabsChangedPayload {
  readonly taskId: string
  readonly state: SharedTabs | null
  readonly rev: number
  readonly at: number
}

const TOMBSTONE_CAP = 256
const SAVE_DEBOUNCE_MS = 250
const SAVE_RETRY_MS = 2_000
const VOLATILE_FIELDS: ReadonlySet<string> = new Set(["lastTitle", "liveVendor"])

function isStructural(op: TabOp): boolean {
  if (op.op !== "patch") return true
  return [...Object.keys(op.set ?? {}), ...(op.unset ?? [])].some((key) => !VOLATILE_FIELDS.has(key))
}

export class TabsStore {
  private readonly tabs = new Map<string, SharedTabs>()
  private readonly revs = new Map<string, number>()
  private readonly tombstones = new Map<string, Set<string>>()
  private rev = Date.now()
  private readonly dirty = new Map<string, SharedTabs | null>()
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly persistence: TabsPersistence | undefined,
    private readonly bus: Pick<DaemonEventBus, "publish">,
  ) {}

  init(): void {
    if (!this.persistence) return
    try {
      for (const [taskId, state] of Object.entries(this.persistence.load())) {
        if (state && Array.isArray(state.tabs)) this.tabs.set(taskId, state)
      }
    } catch (err) {
      logDaemonError("tabs-load", err)
    }
  }

  sweep(isLive: (taskId: string) => boolean, anyLive: boolean): number {
    if (!anyLive) return 0
    let swept = 0
    for (const taskId of [...this.tabs.keys()]) {
      if (isLive(taskId)) continue
      this.forget(taskId)
      swept += 1
    }
    return swept
  }

  get(taskId: string): { state: SharedTabs | null; rev: number } {
    return { state: this.tabs.get(taskId) ?? null, rev: this.revs.get(taskId) ?? 0 }
  }

  list(): { tasks: Record<string, SharedTabs>; rev: number } {
    return { tasks: Object.fromEntries(this.tabs), rev: this.rev }
  }

  apply(
    taskId: string,
    ops: readonly TabOp[],
  ): { state: SharedTabs | null; rev: number; opened: readonly (string | null)[] } {
    const result = applyTabOps(this.tabs.get(taskId) ?? null, ops, this.tombstonesOf(taskId))
    if (result.changed) this.commit(taskId, result.state, true, ops.some(isStructural))
    return { state: result.state, rev: this.revs.get(taskId) ?? this.rev, opened: result.opened }
  }

  reserve(taskId: string, count: number): { from: number; to: number } {
    const n = Math.max(1, Math.min(16, Math.floor(count)))
    const { state, from } = reserveOrdinals(this.tabs.get(taskId) ?? null, n)
    this.commit(taskId, state, false)
    return { from, to: from + n }
  }

  release(taskId: string, from: number, to: number): void {
    const current = this.tabs.get(taskId) ?? null
    const next = releaseOrdinals(current, from, to)
    if (next && next !== current) this.commit(taskId, next, false)
  }

  forget(taskId: string): void {
    this.tombstones.delete(taskId)
    if (this.tabs.has(taskId)) this.commit(taskId, null, true)
  }

  flush(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (this.dirty.size === 0 || !this.persistence) return
    const changes = Object.fromEntries(this.dirty)
    try {
      this.persistence.save(changes)
      for (const id of Object.keys(changes)) if (this.dirty.get(id) === changes[id]) this.dirty.delete(id)
    } catch (err) {
      logDaemonError("tabs-save", err)
      this.timer ??= setTimeout(() => this.flush(), SAVE_RETRY_MS)
    }
  }

  private commit(taskId: string, state: SharedTabs | null, publish: boolean, now = true): void {
    if (state) this.tabs.set(taskId, state)
    else this.tabs.delete(taskId)
    this.dirty.set(taskId, state)
    if (now) this.flush()
    else this.timer ??= setTimeout(() => this.flush(), SAVE_DEBOUNCE_MS)
    if (!publish) return
    this.rev += 1
    this.revs.set(taskId, this.rev)
    this.bus.publish("tabs.changed", { taskId, state, rev: this.rev, at: Date.now() })
  }

  private tombstonesOf(taskId: string): Set<string> {
    let set = this.tombstones.get(taskId)
    if (!set) {
      set = new Set()
      this.tombstones.set(taskId, set)
    }
    if (set.size > TOMBSTONE_CAP) {
      const keep = [...set].slice(-TOMBSTONE_CAP / 2)
      set.clear()
      for (const id of keep) set.add(id)
    }
    return set
  }
}
