import type { EngineQuotaUsage, VendorId } from "./contracts.ts"
import type { DaemonEventBus } from "./event-bus.ts"
import type { DaemonRuntimeAdapter } from "./runtime.ts"
import { startTicker } from "./ticker.ts"

export const FRESH_POLL_MS = 15 * 60 * 1000
export const RETRY_BASE_MS = 60 * 1000
export const MIN_FETCH_INTERVAL_MS = 60 * 1000

interface VendorEntry {
  usage: EngineQuotaUsage | null
  attemptedAt: number
  failures: number
  inFlight: Promise<EngineQuotaUsage | null> | null
}

export class QuotaUsageCache {
  private readonly entries = new Map<string, VendorEntry>()

  constructor(
    private readonly runtime: DaemonRuntimeAdapter,
    private readonly bus: DaemonEventBus,
    private readonly now: () => number = Date.now,
  ) {}

  peek(vendor: VendorId): EngineQuotaUsage | null {
    return this.entries.get(vendor)?.usage ?? null
  }

  async get(vendor: VendorId, maxAgeMs: number): Promise<EngineQuotaUsage | null> {
    const entry = this.entry(vendor)
    const age = this.now() - (entry.usage?.capturedAt ?? 0)
    if (entry.usage && age <= maxAgeMs) return entry.usage
    if (entry.inFlight) return entry.inFlight
    if (this.now() - entry.attemptedAt < MIN_FETCH_INTERVAL_MS) return entry.usage
    return this.fetch(vendor, entry)
  }

  async refreshIfDue(vendor: VendorId): Promise<void> {
    const entry = this.entry(vendor)
    const retryAfter = entry.failures === 0 ? 0 : Math.min(RETRY_BASE_MS * 2 ** (entry.failures - 1), FRESH_POLL_MS)
    const dueAfter = entry.usage ? FRESH_POLL_MS : retryAfter
    if (this.now() - entry.attemptedAt < dueAfter) return
    await this.fetch(vendor, entry)
  }

  private entry(vendor: VendorId): VendorEntry {
    const existing = this.entries.get(vendor)
    if (existing) return existing
    const fresh: VendorEntry = { usage: null, attemptedAt: 0, failures: 0, inFlight: null }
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
        if (usage) {
          entry.failures = 0
          const changed = JSON.stringify(usage.windows) !== JSON.stringify(entry.usage?.windows)
          entry.usage = usage
          if (changed) this.publish()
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
      if (entry.usage) usage[vendor] = entry.usage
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
      for (const vendor of new Set(listVendors())) void cache.refreshIfDue(vendor)
    },
  })
}
