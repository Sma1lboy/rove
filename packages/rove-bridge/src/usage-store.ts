import type { EngineContextUsage, EngineQuotaUsage } from "@sma1lboy/rove-daemon/daemon/contracts"

export interface UsageWindowRow {
  readonly kind: string
  readonly label: string
  readonly percent: number
  readonly resetsAt: number | null
}

export interface UsageVendorRow {
  readonly vendor: string
  readonly capturedAt: number
  readonly windows: readonly UsageWindowRow[]
}

export class UsageStore {
  private rows: readonly UsageVendorRow[] | null = null
  private sessions: ReadonlyMap<string, EngineContextUsage> | null = null

  set(snapshot: ReadonlyMap<string, EngineQuotaUsage> | null): void {
    this.rows =
      snapshot === null
        ? null
        : [...snapshot.entries()]
            .map(([vendor, usage]) => ({
              vendor,
              capturedAt: usage.capturedAt,
              windows: usage.windows.map(({ kind, label, percent, resetsAt }) => ({ kind, label, percent, resetsAt })),
            }))
            .sort((a, b) => a.vendor.localeCompare(b.vendor))
  }

  get(): readonly UsageVendorRow[] | null {
    return this.rows
  }

  setContext(map: ReadonlyMap<string, EngineContextUsage> | null): void {
    this.sessions = map
  }

  context(session: string): EngineContextUsage | null {
    return this.sessions?.get(session) ?? null
  }
}

export const usageStore = new UsageStore()
