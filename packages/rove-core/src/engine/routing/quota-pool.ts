import type { EngineQuotaAccount, EngineQuotaUsage } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import type { VendorId } from "../../types/vendor.ts"
import { claudeQuotaEnabled } from "../adapters/claude-code-local/quota.ts"
import { engineEntry } from "../core/registry.ts"
import { listProfilesForVendor } from "./profiles.ts"

async function directIdentity(vendor: VendorId): Promise<{ readonly label: string; readonly plan?: string }> {
  const status = await engineEntry(vendor)
    .detectAccount?.()
    .catch(() => null)
  const account = status?.account as { email?: unknown; plan?: unknown } | undefined
  const label = typeof account?.email === "string" ? account.email : ""
  const plan = typeof account?.plan === "string" && account.plan ? account.plan : undefined
  return plan ? { label, plan } : { label }
}

export function quotaEnabled(vendor: VendorId): boolean {
  return vendor !== "claude" || claudeQuotaEnabled()
}

export async function collectQuotaUsage(vendor: VendorId): Promise<EngineQuotaUsage | null> {
  if (!quotaEnabled(vendor)) return null
  const probe = engineEntry(vendor).quotaUsage
  if (!probe) return null
  const profiles = listProfilesForVendor(vendor).filter((profile) => profile.dir)
  const [direct, ...rest] = await Promise.all([
    probe().catch(() => null),
    ...profiles.map((profile) => probe(profile.dir).catch(() => null)),
  ])
  const accounts: EngineQuotaAccount[] = []
  if (direct) {
    const { label, plan } = await directIdentity(vendor)
    accounts.push({
      id: "direct",
      label,
      source: "direct",
      ...(plan ? { plan } : {}),
      active: true,
      windows: direct.windows,
      capturedAt: direct.capturedAt,
    })
  }
  profiles.forEach((profile, i) => {
    const usage = rest[i]
    if (!usage) return
    accounts.push({
      id: `profile:${profile.name}`,
      label: profile.name,
      source: "profile",
      windows: usage.windows,
      capturedAt: usage.capturedAt,
    })
  })
  const newest = accounts[0]
  if (!newest) return null
  return { windows: direct?.windows ?? [], capturedAt: direct?.capturedAt ?? newest.capturedAt, accounts }
}
