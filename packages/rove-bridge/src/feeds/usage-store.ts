import type {
  EngineContextUsage,
  EngineQuotaAccount,
  EngineQuotaUsage,
} from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"

interface UsageWindowRow {
  readonly kind: string
  readonly label: string
  readonly percent: number
  readonly resetsAt: number | null
}

interface UsageVendorRow {
  readonly vendor: string
  readonly capturedAt: number
  readonly windows: readonly UsageWindowRow[]
  readonly accounts?: readonly EngineQuotaAccount[]
  readonly via?: "magpie"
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
              ...(usage.accounts ? { accounts: usage.accounts } : {}),
              ...(usage.via ? { via: usage.via } : {}),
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
