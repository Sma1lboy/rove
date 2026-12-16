import type { EngineQuotaOverlay, EngineQuotaUsage, VendorId } from "../contracts/contracts.ts"
import type { DaemonEventBus } from "../runtime/event-bus.ts"
import type { DaemonRuntimeAdapter } from "../runtime/runtime.ts"
import { startTicker } from "../runtime/ticker.ts"
import { mergeQuota } from "./quota-merge.ts"

export const FRESH_POLL_MS = 15 * 60 * 1000
export const RETRY_BASE_MS = 60 * 1000
export const MIN_FETCH_INTERVAL_MS = 60 * 1000

interface VendorEntry {
  usage: EngineQuotaUsage | null
  remote: EngineQuotaUsage | null
  attemptedAt: number
  failures: number
  inFlight: Promise<EngineQuotaUsage | null> | null
}

export class QuotaUsageCache {
  private readonly entries = new Map<string, VendorEntry>()
  private overlay: ReadonlyMap<string, EngineQuotaOverlay> = new Map()
  private overlayInFlight: Promise<void> | null = null

  constructor(
    private readonly runtime: DaemonRuntimeAdapter,
    private readonly bus: DaemonEventBus,
    private readonly now: () => number = Date.now,
  ) {}

  private enabled(vendor: VendorId): boolean {
    if (this.runtime.quotaEnabled?.(vendor) !== false) return true
    const previous = this.entries.get(vendor)
    this.entries.delete(vendor)
    if (previous?.usage) this.publish()
    return false
  }

  peek(vendor: VendorId): EngineQuotaUsage | null {
    if (!this.enabled(vendor)) return null
    return this.entries.get(vendor)?.usage ?? null
  }

  async get(vendor: VendorId, maxAgeMs: number): Promise<EngineQuotaUsage | null> {
    if (!this.enabled(vendor)) return null
    const entry = this.entry(vendor)
    const age = this.now() - (entry.usage?.capturedAt ?? 0)
    if (entry.usage && age <= maxAgeMs) return entry.usage
    if (entry.inFlight) return entry.inFlight
    if (this.now() - entry.attemptedAt < MIN_FETCH_INTERVAL_MS) return entry.usage
    return this.fetch(vendor, entry)
  }

  async refreshIfDue(vendor: VendorId): Promise<void> {
    if (!this.enabled(vendor)) return
    const entry = this.entry(vendor)
    const retryAfter = entry.failures === 0 ? 0 : Math.min(RETRY_BASE_MS * 2 ** (entry.failures - 1), FRESH_POLL_MS)
    const dueAfter = entry.usage ? FRESH_POLL_MS : retryAfter
    if (this.now() - entry.attemptedAt < dueAfter) return
    await this.fetch(vendor, entry)
  }

  refreshOverlay(): Promise<void> {
    if (!this.runtime.quotaOverlay) return Promise.resolve()
    this.overlayInFlight ??= this.runtime
      .quotaOverlay()
      .catch(() => new Map<string, EngineQuotaOverlay>())
      .then((overlay) => {
        this.overlayInFlight = null
        const gone = [...this.overlay.keys()].filter((vendor) => !overlay.has(vendor))
        this.overlay = overlay
        let changed = false
        for (const vendor of [...overlay.keys(), ...gone]) changed = this.settle(vendor) || changed
        if (changed) this.publish()
      })
    return this.overlayInFlight
  }

  private settle(vendor: string): boolean {
    if (!this.enabled(vendor)) return false
    const entry = this.entry(vendor)
    const next = mergeQuota(entry.remote, this.overlay.get(vendor))
    const { capturedAt: _a, ...was } = entry.usage ?? { capturedAt: 0 }
    const { capturedAt: _b, ...now } = next ?? { capturedAt: 0 }
    entry.usage = next
    return JSON.stringify(was) !== JSON.stringify(now)
  }

  private entry(vendor: VendorId): VendorEntry {
    const existing = this.entries.get(vendor)
    if (existing) return existing
    const fresh: VendorEntry = { usage: null, remote: null, attemptedAt: 0, failures: 0, inFlight: null }
    this.entries.set(vendor, fresh)
    return fresh
  }

  private fetch(vendor: VendorId, entry: VendorEntry): Promise<EngineQuotaUsage | null> {
    if (entry.inFlight) return entry.inFlight
    entry.attemptedAt = this.now()
    entry.inFlight = this.runtime
      .quotaUsage(vendor)
      .catch(() => null)
      .then((usage) => {
        entry.inFlight = null
        if (!this.enabled(vendor) || this.entries.get(vendor) !== entry) return null
        if (usage) {
          entry.failures = 0
          entry.remote = usage
          if (this.settle(vendor)) this.publish()
        } else {
          entry.failures += 1
        }
        return entry.usage
      })
    return entry.inFlight
  }

  private publish(): void {
    const usage: Record<string, EngineQuotaUsage> = {}
    for (const [vendor, entry] of this.entries) {
      if (entry.usage && this.runtime.quotaEnabled?.(vendor) !== false) usage[vendor] = entry.usage
    }
    this.bus.publish("usage.snapshot", { usage })
  }
}

export function startQuotaUsagePoller(
  cache: QuotaUsageCache,
  listVendors: () => readonly VendorId[],
  hasSubscribers: () => boolean,
  tickMs: number = MIN_FETCH_INTERVAL_MS,
): () => void {
  return startTicker({
    name: "quota-usage-poller",
    tickMs,
    gate: hasSubscribers,
    immediate: true,
    run: () => {
      void cache.refreshOverlay()
      for (const vendor of new Set(listVendors())) void cache.refreshIfDue(vendor)
    },
  })
}
